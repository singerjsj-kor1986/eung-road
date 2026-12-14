import { extractSiGunGu } from '@/lib/schedule/utils';
import { inKorea } from './geo';
import { ReverseGeocodeError, reverseGeocodeCredentials } from './naverReverse';

const GEOCODE_URL = 'https://maps.apigw.ntruss.com/map-geocode/v2/geocode';

export interface GeocodedAddress {
  roadAddress: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
}

function plain(value: unknown): string {
  return typeof value === 'string'
    ? value
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
    : '';
}

function usable(address: string, longitude: number, latitude: number): string {
  if (!address || address.length > 200 || /[<>]/.test(address)) return '';
  if (!extractSiGunGu(address)) return '';
  if (Number.isFinite(longitude) && Number.isFinite(latitude) && !inKorea(latitude, longitude)) return '';
  return address;
}

/** 주소 문자열만 좌표와 주소로 조회합니다. 검색어로 주소를 만들지 않습니다. */
export async function geocodeAddress(query: string): Promise<GeocodedAddress[]> {
  const credentials = reverseGeocodeCredentials();
  if (!credentials) {
    throw new ReverseGeocodeError('주소 검색 인증키가 없습니다. 주소는 직접 입력할 수 있습니다.', 'not_configured');
  }

  const url = new URL(GEOCODE_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('count', '5');

  let response: Response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: {
        'X-NCP-APIGW-API-KEY-ID': credentials.id,
        'X-NCP-APIGW-API-KEY': credentials.secret,
      },
    });
  } catch {
    throw new ReverseGeocodeError('주소 검색에 연결하지 못했습니다. 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  if (response.status === 401 || response.status === 403) {
    throw new ReverseGeocodeError('네이버 지오코딩 API 구독이 필요합니다. 주소는 직접 입력할 수 있습니다.', 'not_subscribed');
  }
  if (!response.ok) {
    throw new ReverseGeocodeError('주소 검색에 연결하지 못했습니다. 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ReverseGeocodeError('주소 검색에 연결하지 못했습니다. 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  const body = payload && typeof payload === 'object' ? payload as { status?: unknown; addresses?: unknown } : {};
  const status = typeof body.status === 'string' ? body.status : '';
  if (status && status !== 'OK') {
    throw new ReverseGeocodeError('주소 검색 결과를 확인하지 못했습니다. 주소는 직접 입력할 수 있습니다.', 'not_found');
  }

  const rows = Array.isArray(body.addresses) ? body.addresses : [];
  const seen = new Set<string>();
  const items: GeocodedAddress[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const record = row as { roadAddress?: unknown; jibunAddress?: unknown; x?: unknown; y?: unknown };
    const longitude = Number(record.x);
    const latitude = Number(record.y);
    const roadAddress = usable(plain(record.roadAddress), longitude, latitude);
    const address = usable(plain(record.jibunAddress), longitude, latitude);
    if (!roadAddress && !address) continue;
    const key = `${roadAddress}|${address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const located = Number.isFinite(latitude) && Number.isFinite(longitude) && inKorea(latitude, longitude);
    items.push({
      roadAddress,
      address,
      latitude: located ? latitude : null,
      longitude: located ? longitude : null,
    });
    if (items.length >= 5) break;
  }
  return items;
}
