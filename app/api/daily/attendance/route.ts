import { NextResponse } from 'next/server';
import { clockDaily, currentDailyShift, DailyStoreError } from '@/lib/admin/dailyStore';
import { adminError, requireDaily } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

function fail(error: unknown) {
  if (error instanceof DailyStoreError) return adminError(error.message, error.status);
  return adminError('출퇴근을 처리하지 못했습니다.', 500);
}

export async function GET(request: Request) {
  const auth = await requireDaily(request);
  if (auth.error) return auth.error;
  try {
    const shift = await currentDailyShift(auth.actor.staffId);
    return NextResponse.json({ ok: true, name: auth.actor.name, shift });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireDaily(request);
  if (auth.error) return auth.error;
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    latitude?: unknown;
    longitude?: unknown;
    accuracy?: unknown;
    location?: unknown;
  } | null;
  if (body?.action !== 'in' && body?.action !== 'out') return adminError('출근 또는 퇴근만 기록할 수 있습니다.', 400);
  try {
    const shift = await clockDaily(auth.actor.staffId, body.action, body);
    return NextResponse.json({ ok: true, name: auth.actor.name, shift });
  } catch (error) {
    return fail(error);
  }
}
