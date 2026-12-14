import { NextResponse } from 'next/server';
import { createDailyWorker, DailyStoreError, listDailyWorkers } from '@/lib/admin/dailyStore';
import { koreaMonthKey } from '@/lib/admin/dailyRules';
import { adminError, requireManager } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  if (error instanceof DailyStoreError) return adminError(error.message, error.status);
  return adminError('일용직 계정을 처리하지 못했습니다.', 500);
}

export async function GET(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const month = new URL(request.url).searchParams.get('month') || koreaMonthKey(new Date());
  try {
    const workers = await listDailyWorkers(month);
    return NextResponse.json({ ok: true, workers });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as Record<string, string | boolean> | null;
  if (!body) return adminError('입력 내용을 확인하세요.', 400);
  try {
    const worker = await createDailyWorker({
      displayName: String(body.displayName ?? ''),
      accountId: String(body.accountId ?? ''),
      password: String(body.password ?? ''),
      phone: String(body.phone ?? ''),
      address: String(body.address ?? ''),
      bankName: String(body.bankName ?? ''),
      accountNumber: String(body.accountNumber ?? ''),
      accountHolder: String(body.accountHolder ?? ''),
      active: body.active !== false,
      residentNumber: String(body.residentNumber ?? ''),
    });
    return NextResponse.json({ ok: true, worker }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
