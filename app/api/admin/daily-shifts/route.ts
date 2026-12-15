import { NextResponse } from 'next/server';
import {
  approvalCounts,
  approveShift,
  bulkApproveNormal,
  DailyStoreError,
  editShift,
  listManagedShifts,
  rejectShift,
  shiftEvents,
  shiftsToCsv,
} from '@/lib/admin/dailyStore';
import { koreaDateKey, koreaMonthKey } from '@/lib/admin/dailyRules';
import { adminError, requireManager } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  if (error instanceof DailyStoreError) return adminError(error.message, error.status);
  return adminError('근무기록을 처리하지 못했습니다.', 500);
}

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const month = url.searchParams.get('month') || koreaMonthKey(new Date());
  const name = url.searchParams.get('name') ?? '';
  const status = url.searchParams.get('status') ?? 'all';
  try {
    if (url.searchParams.get('counts') === '1') {
      return NextResponse.json({ ok: true, ...(await approvalCounts(koreaDateKey(new Date()))) });
    }
    if (url.searchParams.get('events')) {
      const events = await shiftEvents(url.searchParams.get('events') ?? '');
      return NextResponse.json({ ok: true, events });
    }
    const data = await listManagedShifts({
      month,
      name,
      status: url.searchParams.get('format') === 'csv' ? 'all' : status,
      queue: url.searchParams.get('queue') === '1',
    });
    if (url.searchParams.get('format') === 'csv') {
      return new NextResponse(shiftsToCsv(data.shifts), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="attendance-${month}.csv"`,
        },
      });
    }
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    shiftId?: string;
    reason?: string;
    month?: string;
    clockInAt?: string;
    clockOutAt?: string;
    jobId?: string | null;
    jobIds?: string[];
    updatedAt?: string;
  } | null;
  if (!body?.action) return adminError('처리할 작업을 선택하세요.', 400);
  try {
    if (body.action === 'approve') await approveShift(String(body.shiftId ?? ''), auth.actor, body.updatedAt);
    else if (body.action === 'reject') await rejectShift(String(body.shiftId ?? ''), auth.actor, body.reason ?? '', body.updatedAt);
    else if (body.action === 'bulk-approve') {
      const count = await bulkApproveNormal(auth.actor, body.month || koreaMonthKey(new Date()));
      return NextResponse.json({ ok: true, count });
    } else if (body.action === 'edit' || body.action === 'supplement') {
      await editShift(String(body.shiftId ?? ''), auth.actor, {
        reason: body.reason ?? '',
        clockInAt: body.clockInAt,
        clockOutAt: body.clockOutAt,
        jobId: body.jobId,
        jobIds: Array.isArray(body.jobIds) ? body.jobIds.map((value) => String(value)) : undefined,
        expectedUpdatedAt: body.updatedAt,
      });
    } else return adminError('처리할 작업을 선택하세요.', 400);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
