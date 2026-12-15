import { NextResponse } from 'next/server';
import { adminError, requireManager } from '@/lib/admin/http';
import {
  addPayment,
  billingDetail,
  BillingRow,
  BillingStoreError,
  listBilling,
  removePayment,
  saveInvoice,
  savePhotoSheet,
  saveSettlement,
} from '@/lib/admin/billing';
import { uncollectedAmount, VatMode, WorkflowStatus } from '@/lib/admin/billingMath';
import { withinOneYear } from '@/lib/admin/jobPeriod';
import { getKoreaTodayKey } from '@/lib/schedule/utils';

export const dynamic = 'force-dynamic';

const STATUSES = new Set<WorkflowStatus>(['settlement_pending', 'invoice_pending', 'payment_pending', 'partial', 'collected']);
const PAGE_SIZE = 20;

function failure(error: unknown, fallback: string) {
  if (error instanceof BillingStoreError) return adminError(error.message, error.status);
  return adminError(error instanceof Error ? error.message : fallback, 400);
}

function totals(rows: BillingRow[]) {
  return rows.reduce((sum, row) => ({
    settlement: sum.settlement + row.settlementTotal,
    invoice: sum.invoice + row.invoiceAmount,
    paid: sum.paid + row.paid,
    outstanding: sum.outstanding + row.outstanding,
    unbilled: sum.unbilled + row.unbilled,
    billedOutstanding: sum.billedOutstanding + row.billedOutstanding,
    overpaid: sum.overpaid + row.overpaid,
    uncollected: sum.uncollected + uncollectedAmount(row.status, row.unbilled, row.billedOutstanding),
  }), { settlement: 0, invoice: 0, paid: 0, outstanding: 0, unbilled: 0, billedOutstanding: 0, overpaid: 0, uncollected: 0 });
}

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  try {
    const url = new URL(request.url);
    const today = getKoreaTodayKey(new Date());
    const jobId = url.searchParams.get('job') ?? '';
    if (jobId) {
      const detail = await billingDetail(jobId, today);
      return NextResponse.json({ ok: true, ...detail });
    }
    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') ?? '';
    if ((from || to) && !withinOneYear(from, to)) {
      return adminError('완료일 조회는 시작일부터 최대 1년이며, 종료일은 시작일보다 이전일 수 없습니다.', 400);
    }
    const status = url.searchParams.get('status') ?? '';
    if (status && status !== 'open' && status !== 'all' && !STATUSES.has(status as WorkflowStatus)) return adminError('경리 업무 상태를 확인하세요.', 400);
    const query = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const late = url.searchParams.get('late') === '1';
    const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
    const listed = await listBilling(today);
    const filtered = listed.jobs.filter((job) => {
      if (from && to && (!job.completedOn || job.completedOn < from || job.completedOn > to)) return false;
      if (status === 'open' && job.status === 'collected') return false;
      if (status && status !== 'open' && status !== 'all' && job.status !== status) return false;
      if (late && !job.overdue) return false;
      if (!query) return true;
      return [job.siteName, job.clientName, job.region].join(' ').toLowerCase().includes(query);
    }).sort((left, right) => right.completedOn.localeCompare(left.completedOn) || left.siteName.localeCompare(right.siteName, 'ko'));
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(page, pages);
    return NextResponse.json({
      ok: true,
      storageReady: listed.storageReady,
      scope: 'filtered',
      filteredTotals: totals(filtered),
      allTotals: totals(listed.jobs),
      count: filtered.length,
      page: current,
      pages,
      jobs: filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    });
  } catch (error) {
    return failure(error, '공사대금을 불러오지 못했습니다.');
  }
}

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  try {
    const body = await request.json() as {
      action?: string;
      jobId?: string;
      state?: 'draft' | 'confirmed';
      vatMode?: VatMode;
      memo?: string;
      lines?: Array<{ workItem?: string; spec?: string; unit?: string; quantity?: unknown; unitPrice?: unknown; kind?: string; note?: string }>;
      amount?: unknown;
      billedOn?: string;
      dueOn?: string;
      paidOn?: string;
      paymentId?: string;
      correctionReason?: string;
      reason?: string;
      adjustment?: unknown;
      expectedUpdatedAt?: string;
      requestId?: string;
      items?: Array<{ photoId?: string; caption?: string }>;
    };
    const jobId = String(body.jobId ?? '');
    if (body.action === 'settlement') {
      await saveSettlement(jobId, {
        state: body.state === 'confirmed' ? 'confirmed' : 'draft',
        vatMode: body.vatMode ?? 'exclusive',
        memo: body.memo ?? '',
        adjustment: body.adjustment,
        expectedUpdatedAt: String(body.expectedUpdatedAt ?? ''),
        lines: Array.isArray(body.lines) ? body.lines : [],
        correctionReason: String(body.correctionReason ?? ''),
      }, auth.actor?.name ?? '');
    } else if (body.action === 'invoice') {
      await saveInvoice(jobId, { ...body, correctionReason: String(body.correctionReason ?? '') }, auth.actor?.name ?? '');
    } else if (body.action === 'payment') {
      await addPayment(jobId, { ...body, requestId: String(body.requestId ?? '') });
    } else if (body.action === 'delete-payment') {
      await removePayment(jobId, String(body.paymentId ?? ''), {
        reason: String(body.reason ?? ''),
        actorName: auth.actor?.name ?? '',
      });
    } else if (body.action === 'sheet') {
      await savePhotoSheet(jobId, Array.isArray(body.items) ? body.items : []);
    } else {
      return adminError('요청한 대금 작업을 찾을 수 없습니다.', 400);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error, '공사대금을 저장하지 못했습니다.');
  }
}
