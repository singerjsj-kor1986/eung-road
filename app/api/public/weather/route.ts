import { NextResponse } from 'next/server';
import { getPublicWeather } from '@/lib/weather/kma';

export const dynamic = 'force-dynamic';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 홈페이지 캘린더용 날씨. 지역명만 받고, 현장 정보는 조회하지 않습니다. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const regions = (url.searchParams.get('regions') ?? '')
    .split(',')
    .map((region) => region.trim())
    .filter(Boolean)
    .slice(0, 16);

  if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to) || from > to || regions.length === 0) {
    return NextResponse.json({
      available: false,
      reason: '날씨 조회 조건이 올바르지 않습니다.',
      source: '기상청 단기예보·중기예보',
      fetchedAt: null,
      days: [],
      unmatched: [],
    });
  }

  try {
    const result = await getPublicWeather(regions, from, to);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({
      available: false,
      reason: '기상청 예보를 불러오지 못했습니다.',
      source: '기상청 단기예보·중기예보',
      fetchedAt: null,
      days: [],
      unmatched: [],
    });
  }
}
