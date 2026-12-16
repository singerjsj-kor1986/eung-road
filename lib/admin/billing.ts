import { getSupabaseServerKey, listFieldJobs } from './repository';
import { listFieldPhotos } from './photos';
import { isDateKey } from './jobPeriod';
import {
  billedOutstanding,
  deriveWorkflow,
  isOverdue,
  overpaidAmount,
  roundQuantity,
  settlementMoney,
  paidTotal,
  unbilledAmount,
  VatMode,
  WorkflowStatus,
} from './billingMath';
import { commitBillingChange, JobLifecycleError } from './jobLifecycle';
import { FieldJob, FieldPhoto } from './types';
import { workItemLabel } from './workItems';

export const BILLING_SQL_HINT = '공사대금 저장소가 없습니다. Supabase SQL Editor에서 supabase/billing.sql 을 실행하세요. 기존 현장, 직원, 사진, 시공 실적은 삭제되지 않습니다.';

export class BillingStoreError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface BillingRow {
  jobId: string;
  siteName: string;
  clientName: string;
  region: string;
  completedOn: string;
  status: WorkflowStatus;
  invoiceAmount: number;
  paid: number;
  outstanding: number;
  unbilled: number;
  billedOutstanding: number;
  overpaid: number;
  overdue: boolean;
  settlementTotal: number;
  dueOn: string;
}

export interface SettlementLine {
  id: string;
  workItem: string;
  spec: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  kind: 'billable' | 'reference' | 'lump';
  note: string;
}

export interface PaymentRecord {
  id: string;
  paidOn: string;
  amount: number;
  memo: string;
  cancelledAt: string | null;
  cancelledBy: string;
  cancelReason: string;
}

export interface SheetItem {
  photoId: string;
  caption: string;
  sortOrder: number;
}

interface SettlementRow {
  job_id: string;
  state: 'draft' | 'confirmed';
  vat_mode: VatMode;
  memo: string;
  confirmed_at: string | null;
  adjustment?: number | string | null;
  updated_at?: string | null;
}

interface LineRow {
  id: string;
  job_id: string;
  sort_order: number;
  work_item: string;
  spec: string;
  unit: string;
  quantity: number | string;
  unit_price: number | string;
  amount: number | string;
  line_kind?: string | null;
  note?: string | null;
}

interface InvoiceRow {
  job_id: string;
  amount: number | string;
  billed_on: string;
  due_on: string | null;
  memo: string;
}

interface PaymentRow {
  id: string;
  job_id: string;
  paid_on: string;
  amount: number | string;
  memo: string;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancel_reason?: string | null;
}

interface SheetRow {
  photo_id: string;
  job_id: string;
  sort_order: number;
  caption: string;
}

function seoulDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function asInt(value: number | string): number {
  const amount = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(amount) ? Math.round(amount) : 0;
}

async function selectRows<T>(path: string, extended: string, basic: string): Promise<T[]> {
  const first = await billingRest(`${path}${extended}`, { headers: { Accept: 'application/json' } });
  if (first.ok) return first.json() as Promise<T[]>;
  const second = await billingRest(`${path}${basic}`, { headers: { Accept: 'application/json' } });
  if (!second.ok) throw new BillingStoreError('정산 자료를 불러오지 못했습니다.', 503);
  return second.json() as Promise<T[]>;
}

function missingTable(body: string, status: number): boolean {
  return status === 404 || body.includes('PGRST205') || body.includes('42P01') || body.includes('does not exist');
}

async function billingRest(path: string, init: RequestInit = {}): Promise<Response> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new BillingStoreError(BILLING_SQL_HINT, 503);
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    if (missingTable(body, response.status)) throw new BillingStoreError(BILLING_SQL_HINT, 503);
    throw new BillingStoreError('공사대금을 저장하지 못했습니다.', 500);
  }
  return response;
}

async function closedJob(jobId: string): Promise<FieldJob> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) throw new BillingStoreError('현장을 찾지 못했습니다.', 404);
  const jobs = await listFieldJobs();
  const job = jobs.find((item) => item.id === jobId && item.status === 'closed');
  if (!job) throw new BillingStoreError('시공완료된 현장만 대금관리에 넣을 수 있습니다.', 404);
  return job;
}

function rowFromParts(
  job: FieldJob,
  settlement: SettlementRow | undefined,
  lines: LineRow[],
  invoice: InvoiceRow | undefined,
  payments: PaymentRow[],
  today: string,
): BillingRow {
  const jobLines = lines.filter((line) => line.job_id === job.id && line.line_kind !== 'reference');
  const summary = settlementMoney(
    jobLines.map((line) => ({ quantity: Number(line.quantity) || 0, unitPrice: asInt(line.unit_price) })),
    settlement?.vat_mode ?? 'exclusive',
    asInt(settlement?.adjustment ?? 0),
  );
  const confirmed = settlement?.state === 'confirmed';
  const paymentAmounts = payments
    .filter((item) => item.job_id === job.id && !item.cancelled_at)
    .map((item) => asInt(item.amount));
  const hasInvoice = Boolean(invoice);
  const invoiceAmount = invoice ? asInt(invoice.amount) : 0;
  const paid = paidTotal(paymentAmounts);
  const status = deriveWorkflow({
    confirmed,
    hasInvoice,
    invoiceAmount,
    payments: paymentAmounts,
    settlementTotal: confirmed ? summary.total : 0,
  });
  const completedOn = seoulDate(job.completedAt);
  return {
    jobId: job.id,
    siteName: job.siteName,
    clientName: job.clientName,
    region: job.region,
    completedOn,
    status,
    invoiceAmount: hasInvoice ? invoiceAmount : 0,
    paid,
    outstanding: hasInvoice ? invoiceAmount - paid : 0,
    unbilled: unbilledAmount(confirmed, summary.total, hasInvoice, invoiceAmount),
    billedOutstanding: billedOutstanding(hasInvoice, invoiceAmount, paid),
    overpaid: overpaidAmount(hasInvoice, invoiceAmount, paid, paymentAmounts.length),
    overdue: Boolean(invoice?.due_on) && isOverdue(invoice?.due_on ?? '', today, status),
    settlementTotal: confirmed ? summary.total : 0,
    dueOn: invoice?.due_on ?? '',
  };
}

export async function listBilling(today: string): Promise<{ storageReady: boolean; jobs: BillingRow[] }> {
  const jobs = (await listFieldJobs()).filter((job) => job.status === 'closed');
  try {
    const [settlements, lines, invoices, payments] = await Promise.all([
      selectRows<SettlementRow>('job_settlements?select=', 'job_id,state,vat_mode,memo,adjustment,confirmed_at,updated_at', 'job_id,state,vat_mode,memo,confirmed_at,updated_at'),
      selectRows<LineRow>('job_settlement_lines?select=', 'id,job_id,sort_order,work_item,spec,unit,quantity,unit_price,amount,line_kind,note', 'id,job_id,sort_order,work_item,spec,unit,quantity,unit_price,amount'),
      billingRest('job_invoices?select=job_id,amount,billed_on,due_on,memo', { headers: { Accept: 'application/json' } }).then((response) => response.json() as Promise<InvoiceRow[]>),
      readPayments('select=id,job_id,paid_on,amount,memo,cancelled_at,cancelled_by,cancel_reason'),
    ]);
    const settlementByJob = new Map(settlements.map((row) => [row.job_id, row]));
    const invoiceByJob = new Map(invoices.map((row) => [row.job_id, row]));
    return {
      storageReady: true,
      jobs: jobs.map((job) => rowFromParts(job, settlementByJob.get(job.id), lines, invoiceByJob.get(job.id), payments, today)),
    };
  } catch (error) {
    if (error instanceof BillingStoreError && error.status === 503) {
      return { storageReady: false, jobs: jobs.map((job) => rowFromParts(job, undefined, [], undefined, [], today)) };
    }
    throw error;
  }
}

function cleanText(value: unknown, limit: number, label: string): string {
  const text = String(value ?? '').normalize('NFKC').trim();
  if (text.length > limit) throw new BillingStoreError(`${label}은 ${limit}자 이내로 입력하세요.`, 400);
  return text;
}

function won(value: unknown, label: string, allowZero: boolean): number {
  const amount = Number(String(value ?? '').replace(/,/g, ''));
  if (!Number.isInteger(amount) || amount < (allowZero ? 0 : 1) || amount > 9_999_999_999) {
    throw new BillingStoreError(`${label}은 원 단위 정수로 입력하세요.`, 400);
  }
  return amount;
}

export async function billingDetail(jobId: string, today: string) {
  const job = await closedJob(jobId);
  const overview = await listBilling(today);
  const summary = overview.jobs.find((item) => item.jobId === jobId);
  let settlement: SettlementRow | null = null;
  let lines: SettlementLine[] = [];
  let invoice: { amount: number; billedOn: string; dueOn: string; memo: string } | null = null;
  let payments: PaymentRecord[] = [];
  let sheet: SheetItem[] = [];
  let photos: FieldPhoto[] = [];
  if (overview.storageReady) {
    const [settlementRows, lineRows, invoiceRows, paymentRows, sheetRows, photoRows] = await Promise.all([
      selectRows<SettlementRow>(`job_settlements?job_id=eq.${jobId}&select=`, 'job_id,state,vat_mode,memo,adjustment,confirmed_at,updated_at', 'job_id,state,vat_mode,memo,confirmed_at,updated_at'),
      selectRows<LineRow>(`job_settlement_lines?job_id=eq.${jobId}&order=sort_order.asc&select=`, 'id,job_id,sort_order,work_item,spec,unit,quantity,unit_price,amount,line_kind,note', 'id,job_id,sort_order,work_item,spec,unit,quantity,unit_price,amount'),
      billingRest(`job_invoices?job_id=eq.${jobId}&select=job_id,amount,billed_on,due_on,memo`, { headers: { Accept: 'application/json' } }).then((response) => response.json() as Promise<InvoiceRow[]>),
      readPayments(`job_id=eq.${jobId}&select=id,job_id,paid_on,amount,memo,cancelled_at,cancelled_by,cancel_reason&order=paid_on.asc,created_at.asc`),
      billingRest(`job_photo_sheet_items?job_id=eq.${jobId}&select=photo_id,job_id,sort_order,caption&order=sort_order.asc`, { headers: { Accept: 'application/json' } }).then((response) => response.json() as Promise<SheetRow[]>),
      listFieldPhotos(jobId),
    ]);
    settlement = settlementRows[0] ?? null;
    lines = lineRows.map((line) => ({
      id: line.id,
      workItem: line.work_item,
      spec: line.spec,
      unit: line.unit,
      quantity: Number(line.quantity) || 0,
      unitPrice: asInt(line.unit_price),
      amount: asInt(line.amount),
      kind: line.line_kind === 'reference' || line.line_kind === 'lump' ? line.line_kind : 'billable',
      note: line.note ?? '',
    }));
    if (invoiceRows[0]) {
      invoice = {
        amount: asInt(invoiceRows[0].amount),
        billedOn: invoiceRows[0].billed_on,
        dueOn: invoiceRows[0].due_on ?? '',
        memo: invoiceRows[0].memo,
      };
    }
    payments = paymentRows.map((item) => ({
      id: item.id,
      paidOn: item.paid_on,
      amount: asInt(item.amount),
      memo: item.memo,
      cancelledAt: item.cancelled_at ?? null,
      cancelledBy: item.cancelled_by ?? '',
      cancelReason: item.cancel_reason ?? '',
    }));
    sheet = sheetRows.map((item) => ({ photoId: item.photo_id, caption: item.caption, sortOrder: item.sort_order }));
    photos = photoRows;
  }
  const money = settlementMoney(lines, settlement?.vat_mode ?? 'exclusive', asInt(settlement?.adjustment ?? 0));
  return {
    storageReady: overview.storageReady,
    job: {
      id: job.id,
      siteName: job.siteName,
      clientName: job.clientName,
      region: job.region,
      workDate: job.workDate,
      endDate: job.endDate || job.workDate,
      completedOn: seoulDate(job.completedAt),
      workMethods: (job.workItems?.length ? job.workItems : [job.method]).map((id) => workItemLabel(id)),
    },
    summary,
    settlement: {
      state: settlement?.state ?? 'draft',
      vatMode: settlement?.vat_mode ?? 'exclusive',
      memo: settlement?.memo ?? '',
      lines,
      updatedAt: settlement?.updated_at ?? '',
      ...money,
    },
    invoice,
    payments,
    sheet,
    photos: photos.map((photo) => ({
      id: photo.id,
      phase: photo.phase,
      capturedAt: photo.capturedAt,
      uploadedAt: photo.uploadedAt,
      originalName: photo.originalName,
    })),
  };
}

async function commitBilling(name: string, args: Record<string, unknown>) {
  try {
    await commitBillingChange(name, args);
  } catch (error) {
    if (error instanceof JobLifecycleError) throw new BillingStoreError(error.message, error.status);
    throw error;
  }
}

export async function saveSettlement(jobId: string, input: {
  state: 'draft' | 'confirmed';
  vatMode: VatMode;
  memo: string;
  adjustment?: unknown;
  expectedUpdatedAt?: string;
  lines: Array<{ workItem?: string; spec?: string; unit?: string; quantity?: unknown; unitPrice?: unknown; kind?: string; note?: string }>;
  correctionReason?: string;
}, actorName = '') {
  await closedJob(jobId);
  if (input.vatMode !== 'exclusive' && input.vatMode !== 'inclusive' && input.vatMode !== 'none') {
    throw new BillingStoreError('부가세 적용 방식을 선택하세요.', 400);
  }
  if (!Array.isArray(input.lines) || input.lines.length > 80) throw new BillingStoreError('정산 항목은 80개까지 입력할 수 있습니다.', 400);
  if (input.state === 'confirmed' && input.lines.length === 0) throw new BillingStoreError('정산 확정에는 항목이 하나 이상 필요합니다.', 400);
  const memo = cleanText(input.memo, 1000, '정산 메모');
  const adjustment = Number(String(input.adjustment ?? 0).replace(/,/g, ''));
  if (!Number.isInteger(adjustment) || adjustment < -9_999_999_999 || adjustment > 9_999_999_999) {
    throw new BillingStoreError('조정금액은 원 단위 정수로 입력하세요.', 400);
  }
  const lines = input.lines.map((line) => {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity) || quantity < 0 || quantity > 999999) throw new BillingStoreError('수량을 확인하세요.', 400);
    const unitPrice = won(line.unitPrice, '단가', true);
    const roundedQty = roundQuantity(quantity);
    const kind = line.kind === 'reference' || line.kind === 'lump' ? line.kind : 'billable';
    return {
      work_item: cleanText(line.workItem, 80, '품목'),
      spec: cleanText(line.spec, 80, '규격'),
      unit: cleanText(line.unit, 20, '단위'),
      quantity: roundedQty,
      unit_price: unitPrice,
      kind,
      note: cleanText(line.note, 80, '비고'),
    };
  });
  await commitBilling('save_job_settlement', {
    p_job_id: jobId,
    p_state: input.state,
    p_vat_mode: input.vatMode,
    p_memo: memo,
    p_lines: [
      ...lines,
      { kind: 'adjustment', unit_price: adjustment, quantity: 0, work_item: '', spec: '', unit: '', note: '' },
      ...(input.expectedUpdatedAt ? [{ kind: 'guard', updated_at: input.expectedUpdatedAt }] : []),
    ],
    p_reason: cleanText(input.correctionReason ?? '', 500, '정산 변경 사유'),
    p_actor_name: actorName.trim().slice(0, 80),
  });
}

export async function saveInvoice(jobId: string, input: { amount?: unknown; billedOn?: string; dueOn?: string; memo?: string; correctionReason?: string }, actorName = '') {
  await closedJob(jobId);
  const billedOn = String(input.billedOn ?? '');
  const dueOn = String(input.dueOn ?? '');
  if (!isDateKey(billedOn)) throw new BillingStoreError('청구일을 선택하세요.', 400);
  if (dueOn && !isDateKey(dueOn)) throw new BillingStoreError('입금 예정일을 확인하세요.', 400);
  if (dueOn && dueOn < billedOn) throw new BillingStoreError('입금 예정일은 청구일보다 이전일 수 없습니다.', 400);
  await commitBilling('save_job_invoice', {
    p_job_id: jobId,
    p_amount: won(input.amount, '청구금액', true),
    p_billed_on: billedOn,
    p_due_on: dueOn || null,
    p_memo: cleanText(input.memo, 1000, '청구 메모'),
    p_reason: cleanText(input.correctionReason ?? '', 500, '청구 변경 사유'),
    p_actor_name: actorName.trim().slice(0, 80),
  });
}

const paymentRequests = new Map<string, { promise: Promise<void>; done: boolean }>();

export async function addPayment(jobId: string, input: { paidOn?: string; amount?: unknown; memo?: string; requestId?: string }) {
  await closedJob(jobId);
  const paidOn = String(input.paidOn ?? '');
  if (!isDateKey(paidOn)) throw new BillingStoreError('실제 입금일을 선택하세요.', 400);
  const amount = won(input.amount, '입금액', false);
  const memo = cleanText(input.memo, 500, '입금 메모');
  const requestId = String(input.requestId ?? '').trim();
  if (requestId && !/^[0-9a-f-]{36}$/i.test(requestId)) throw new BillingStoreError('입금 요청을 확인하지 못했습니다.', 400);
  const save = () => commitBilling('add_job_payment', {
    p_job_id: jobId,
    p_paid_on: paidOn,
    p_amount: amount,
    p_memo: memo,
  });
  if (!requestId) {
    await save();
    return;
  }
  const current = paymentRequests.get(requestId);
  if (current) {
    await current.promise.catch(() => undefined);
    if (paymentRequests.get(requestId)?.done) return;
  }
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slot = { promise: gate, done: false };
  paymentRequests.set(requestId, slot);
  try {
    await save();
    slot.done = true;
    setTimeout(() => {
      if (paymentRequests.get(requestId) === slot) paymentRequests.delete(requestId);
    }, 2 * 60 * 1000);
  } catch (error) {
    if (paymentRequests.get(requestId) === slot) paymentRequests.delete(requestId);
    throw error;
  } finally {
    release();
  }
}

export async function removePayment(jobId: string, paymentId: string, input: { reason: string; actorName: string }) {
  await closedJob(jobId);
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) throw new BillingStoreError('입금 기록을 찾지 못했습니다.', 404);
  const reason = input.reason.trim();
  if (reason.length < 2 || reason.length > 500) throw new BillingStoreError('입금취소 사유를 2자 이상 입력하세요.', 400);
  await commitBilling('remove_job_payment', {
    p_job_id: jobId,
    p_payment_id: paymentId,
    p_reason: reason,
    p_actor_name: input.actorName.trim().slice(0, 80),
  });
}

async function readPayments(query: string): Promise<PaymentRow[]> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new BillingStoreError(BILLING_SQL_HINT, 503);
  const load = async (path: string) => {
    const response = await fetch(`${base}/rest/v1/job_payments?${path}`, {
      cache: 'no-store',
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    return { ok: response.ok, status: response.status, body: await response.text() };
  };
  let result = await load(query);
  if (!result.ok && (result.body.includes('42703') || result.body.includes('cancelled_at'))) {
    result = await load(query.replace(',cancelled_at,cancelled_by,cancel_reason', ''));
  }
  if (!result.ok) {
    if (missingTable(result.body, result.status)) throw new BillingStoreError(BILLING_SQL_HINT, 503);
    throw new BillingStoreError('공사대금을 저장하지 못했습니다.', 500);
  }
  const rows = JSON.parse(result.body) as unknown;
  return Array.isArray(rows) ? rows as PaymentRow[] : [];
}

async function billingRows(path: string): Promise<unknown[] | null> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) return null;
  const response = await fetch(`${base}/rest/v1/${path}`, {
    cache: 'no-store',
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.text();
    if (missingTable(body, response.status)) return null;
    throw new BillingStoreError('공사대금 기록을 확인하지 못했습니다.', 500);
  }
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

/** 시공완료 현장이거나 대금 기록이 있으면 삭제할 수 없습니다. 기록 자체는 지우지 않습니다. */
export async function jobDeletionBlock(jobId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return '현장 식별자가 올바르지 않습니다.';
  const job = (await listFieldJobs()).find((item) => item.id === jobId);
  if (!job) return '삭제할 현장을 찾지 못했습니다.';
  if (job.status === 'closed') {
    return '시공완료된 현장은 삭제할 수 없습니다. 공사대금 기록을 보존하려면 현장을 남겨 두세요.';
  }
  const tables = ['job_settlements', 'job_settlement_lines', 'job_invoices', 'job_payments', 'job_photo_sheet_items'];
  for (const table of tables) {
    const rows = await billingRows(`${table}?job_id=eq.${jobId}&select=job_id&limit=1`);
    if (rows && rows.length > 0) {
      return '공사대금 기록이 있는 현장은 삭제할 수 없습니다. 정산, 청구, 입금, 사진대지 기록은 자동으로 삭제되지 않습니다.';
    }
  }
  return null;
}

export async function savePhotoSheet(jobId: string, items: Array<{ photoId?: string; caption?: string }>) {
  await closedJob(jobId);
  if (!Array.isArray(items) || items.length > 40) throw new BillingStoreError('사진대지에는 사진을 40장까지 넣을 수 있습니다.', 400);
  const photos = await listFieldPhotos(jobId);
  const allowed = new Set(photos.map((photo) => photo.id));
  const seen = new Set<string>();
  const rows = items.map((item, index) => {
    const photoId = String(item.photoId ?? '');
    if (!allowed.has(photoId) || seen.has(photoId)) throw new BillingStoreError('이 현장의 사진만 사진대지에 넣을 수 있습니다.', 400);
    seen.add(photoId);
    return {
      job_id: jobId,
      photo_id: photoId,
      sort_order: index,
      caption: cleanText(item.caption, 200, '사진 설명'),
    };
  });
  await commitBilling('save_job_photo_sheet', { p_job_id: jobId, p_items: rows });
}
