import { NextResponse } from 'next/server';
import { DailyStoreError, listOwnShifts } from '@/lib/admin/dailyStore';
import { adminError, requireDaily } from '@/lib/admin/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireDaily(request);
  if (auth.error) return auth.error;
  try {
    const shifts = await listOwnShifts(auth.actor.staffId);
    return NextResponse.json({
      ok: true,
      shifts: shifts.map((shift) => ({
        id: shift.id,
        workDate: shift.workDate,
        clockInAt: shift.clockInAt,
        clockOutAt: shift.clockOutAt,
        status: shift.status,
        elapsedLabel: shift.elapsedLabel,
        attention: shift.attention,
        rejectionReason: shift.rejectionReason,
        paidTime: false,
      })),
    });
  } catch (error) {
    if (error instanceof DailyStoreError) return adminError(error.message, error.status);
    return adminError('근무기록을 불러오지 못했습니다.', 500);
  }
}
