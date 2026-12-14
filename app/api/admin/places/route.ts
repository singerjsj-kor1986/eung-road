import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { geocodeAddress, GeocodedAddress } from '@/lib/admin/naverGeocode';
import { isNaverSearchConfigured, searchNaverLocal } from '@/lib/admin/naverLocal';
import { ReverseGeocodeError } from '@/lib/admin/naverReverse';

export const dynamic = 'force-dynamic';

interface PlaceHit {
  title: string;
  roadAddress: string;
  address: string;
}

function plain(value: string): string {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function addressHits(query: string): Promise<GeocodedAddress[]> {
  try {
    return await geocodeAddress(query);
  } catch (error) {
    if (error instanceof ReverseGeocodeError && error.reason === 'not_found') return [];
    throw error;
  }
}

async function placeHits(query: string): Promise<PlaceHit[]> {
  if (query.length > 80 || !isNaverSearchConfigured()) return [];
  const items = await searchNaverLocal(query);
  const seen = new Set<string>();
  const places: PlaceHit[] = [];
  for (const item of items) {
    const title = plain(item.title).slice(0, 80);
    const roadAddress = plain(item.roadAddress).slice(0, 200);
    const address = plain(item.address).slice(0, 200);
    if (!title || (!roadAddress && !address)) continue;
    const key = `${title}|${roadAddress}|${address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ title, roadAddress, address });
    if (places.length >= 5) break;
  }
  return places;
}

/** 관리자 검색. 주소는 지오코딩 좌표만, 장소는 명칭과 주소만 돌려주고 원본은 저장하지 않습니다. */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const query = params.get('q')?.trim() ?? '';
  const kind = params.get('kind') === 'address' ? 'address' : 'all';
  if (!query || query.length > 200) {
    return adminError('검색어는 200자 이내로 입력하세요.', 400);
  }

  const [addressOutcome, placeOutcome] = await Promise.allSettled([
    addressHits(query),
    kind === 'address' ? Promise.resolve([]) : placeHits(query),
  ]);

  const addresses = addressOutcome.status === 'fulfilled' ? addressOutcome.value : [];
  const places = placeOutcome.status === 'fulfilled' ? placeOutcome.value : [];
  if (addresses.length === 0 && places.length === 0) {
    const reason = addressOutcome.status === 'rejected' ? addressOutcome.reason : placeOutcome.status === 'rejected' ? placeOutcome.reason : null;
    if (reason instanceof ReverseGeocodeError) {
      const status = reason.reason === 'unavailable' ? 502 : 503;
      return adminError(reason.message, status);
    }
    if (reason) {
      return adminError('검색에 연결하지 못했습니다. 주소는 직접 입력할 수 있습니다.', 502);
    }
  }

  return NextResponse.json({
    ok: true,
    addresses: addresses.map((item) => ({
      roadAddress: item.roadAddress,
      address: item.address,
      latitude: item.latitude,
      longitude: item.longitude,
    })),
    places,
  });
}
