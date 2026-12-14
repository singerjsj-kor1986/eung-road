import { NextResponse } from 'next/server';
import { DailyStoreError, setDailyWorkerActive, updateDailyWorker } from '@/lib/admin/dailyStore';
import { adminError, requireManager } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  if (error instanceof DailyStoreError) return adminError(error.message, error.status);
  return adminError('일용직 계정을 처리하지 못했습니다.', 500);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireManager(request);
  if (auth.error) return auth.error;
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as Record<string, string> | null;
  if (!body) return adminError('입력 내용을 확인하세요.', 400);
  try {
    if (body.action === 'disable' || body.action === 'enable') {
      const worker = await setDailyWorkerActive(id, body.action === 'enable');
      return NextResponse.json({ ok: true, worker });
    }
    const worker = await updateDailyWorker(id, {
      displayName: String(body.displayName ?? ''),
      accountId: String(body.accountId ?? ''),
      password: String(body.password ?? ''),
      phone: String(body.phone ?? ''),
      address: String(body.address ?? ''),
      bankName: String(body.bankName ?? ''),
      accountNumber: body.accountNumber,
      accountHolder: String(body.accountHolder ?? ''),
      residentNumber: String(body.residentNumber ?? ''),
    });
    return NextResponse.json({ ok: true, worker });
  } catch (error) {
    return fail(error);
  }
}
