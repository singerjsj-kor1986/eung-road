import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { inKorea } from '@/lib/admin/geo';
import { ReverseGeocodeError, reverseGeocode } from '@/lib/admin/naverReverse';

export const dynamic = 'force-dynamic';

function coordinate(value: string | null): number | null {
  if (!value || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 관리자만 호출하는 좌표-주소 변환. 주소가 없으면 좌표를 주소로 만들지 않습니다. */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const latitude = coordinate(params.get('lat'));
  const longitude = coordinate(params.get('lng'));
  if (latitude == null || longitude == null || !inKorea(latitude, longitude)) {
    return adminError('한국 범위의 좌표만 주소로 바꿀 수 있습니다.', 400);
  }

  try {
    const found = await reverseGeocode(latitude, longitude);
    return NextResponse.json({ ok: true, address: found.address, region: found.region });
  } catch (error) {
    if (error instanceof ReverseGeocodeError) {
      const status = error.reason === 'not_found' ? 404 : error.reason === 'unavailable' ? 502 : 503;
      return adminError(error.message, status);
    }
    return adminError('좌표를 주소로 바꾸지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 502);
  }
}
