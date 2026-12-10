import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/http';
import { getAdminWeather } from '@/lib/weather/kma';

export const dynamic = 'force-dynamic';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 관리자 현장별 예보. 날짜와 시·군·구만 받으며 일정은 변경하지 않습니다. */
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ available: false, reason: '요청 형식이 올바르지 않습니다.', points: [] }, { status: 400 });
  }

  const rawPoints = (body as { points?: unknown })?.points;
  if (!Array.isArray(rawPoints)) {
    return NextResponse.json({ available: false, reason: '요청 형식이 올바르지 않습니다.', points: [] }, { status: 400 });
  }

  const points = rawPoints.slice(0, 40).flatMap((point) => {
    if (!point || typeof point !== 'object') return [];
    const date = String((point as { date?: unknown }).date ?? '');
    const region = String((point as { region?: unknown }).region ?? '').trim();
    if (!DATE_PATTERN.test(date) || !region || region.length > 40) return [];
    return [{ date, region }];
  });

  try {
    const result = await getAdminWeather(points);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({
      available: false,
      reason: '기상청 예보를 불러오지 못했습니다.',
      source: '기상청 단기예보·중기예보',
      fetchedAt: null,
      points: [],
    });
  }
}
