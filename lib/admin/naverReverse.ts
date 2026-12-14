import { extractSiGunGu } from '@/lib/schedule/utils';
import { inKorea } from './geo';

const REVERSE_URL = 'https://maps.apigw.ntruss.com/map-reversegeocode/v2/gc';

export type ReverseGeocodeReason = 'not_configured' | 'not_subscribed' | 'not_found' | 'unavailable';

export class ReverseGeocodeError extends Error {
  readonly reason: ReverseGeocodeReason;

  constructor(message: string, reason: ReverseGeocodeReason) {
    super(message);
    this.name = 'ReverseGeocodeError';
    this.reason = reason;
  }
}

export interface ReverseAddress {
  address: string;
  region: string;
}

interface ReverseCredentials {
  id: string;
  secret: string;
}

function pair(idName: string, secretName: string): ReverseCredentials | null {
  const id = process.env[idName]?.trim() ?? '';
  const secret = process.env[secretName]?.trim() ?? '';
  if (!id || !secret) return null;
  return { id, secret };
}

/** 지도 비밀키가 있으면 지도 클라이언트 아이디와 함께 사용합니다. 서버용 아이디가 비어 있으면 브라우저 지도 아이디를 사용합니다. */
export function reverseGeocodeCredentials(): ReverseCredentials | null {
  const secret = process.env.NAVER_MAP_CLIENT_SECRET?.trim() ?? '';
  const id = process.env.NAVER_MAP_CLIENT_ID?.trim()
    || process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID?.trim()
    || '';
  if (id && secret) return { id, secret };
  return pair('NAVER_SEARCH_CLIENT_ID', 'NAVER_SEARCH_CLIENT_SECRET');
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function areaName(region: Record<string, unknown>, key: string): string {
  const area = region[key];
  if (!area || typeof area !== 'object') return '';
  return text((area as { name?: unknown }).name);
}

function isAdminUnit(token: string): boolean {
  return /^[가-힣]+(시|군|구)$/.test(token);
}

function lotNumber(land: Record<string, unknown>): string {
  const main = text(land.number1);
  if (!/^\d+$/.test(main)) return '';
  const sub = text(land.number2);
  const number = /^\d+$/.test(sub) && sub !== '0' ? `${main}-${sub}` : main;
  return text(land.type) === '2' ? `산 ${number}` : number;
}

function regionPrefix(area1: string, area2: string, area3: string): string {
  const parts = [area1, area2];
  if (isAdminUnit(area3)) parts.push(area3);
  return parts.filter(Boolean).join(' ');
}

function accept(address: string): ReverseAddress | null {
  const cleaned = address.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 200) return null;
  if (/[<>]/.test(cleaned)) return null;
  if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const region = extractSiGunGu(cleaned);
  if (!region) return null;
  return { address: cleaned, region };
}

function fromResult(result: Record<string, unknown>): ReverseAddress | null {
  const kind = text(result.name);
  const region = result.region && typeof result.region === 'object'
    ? result.region as Record<string, unknown>
    : {};
  const land = result.land && typeof result.land === 'object'
    ? result.land as Record<string, unknown>
    : {};
  const area1 = areaName(region, 'area1');
  const area2 = areaName(region, 'area2');
  const area3 = areaName(region, 'area3');
  const area4 = areaName(region, 'area4');
  const number = lotNumber(land);
  if (!area1 || !number) return null;

  if (kind === 'roadaddr') {
    const road = text(land.name);
    if (!road) return null;
    return accept(`${regionPrefix(area1, area2, area3)} ${road} ${number}`);
  }

  if (kind === 'addr') {
    const place = [area3, area4].filter((part) => part && !isAdminUnit(part)).join(' ');
    if (!place) return null;
    return accept(`${regionPrefix(area1, area2, area3)} ${place} ${number}`);
  }

  return null;
}

/** 응답에 있는 주소 조각만 이어 붙입니다. 좌표로 주소를 만들지 않습니다. */
export function composeReverseAddress(payload: unknown): ReverseAddress | null {
  if (!payload || typeof payload !== 'object') return null;
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return null;
  const rows = results.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  const road = rows.find((item) => text(item.name) === 'roadaddr');
  const jibun = rows.find((item) => text(item.name) === 'addr');
  return (road ? fromResult(road) : null) ?? (jibun ? fromResult(jibun) : null);
}

/** 확정 좌표를 도로명주소, 없으면 지번주소로 바꿉니다. 결과가 없으면 null이 아니라 오류를 던집니다. */
export async function reverseGeocode(latitude: number, longitude: number): Promise<ReverseAddress> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !inKorea(latitude, longitude)) {
    throw new ReverseGeocodeError('한국 범위의 좌표만 주소로 바꿀 수 있습니다.', 'unavailable');
  }

  const credentials = reverseGeocodeCredentials();
  if (!credentials) {
    throw new ReverseGeocodeError('좌표를 주소로 바꿀 인증키가 없습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'not_configured');
  }

  const url = new URL(REVERSE_URL);
  url.searchParams.set('coords', `${longitude},${latitude}`);
  url.searchParams.set('sourcecrs', 'epsg:4326');
  url.searchParams.set('orders', 'roadaddr,addr');
  url.searchParams.set('output', 'json');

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
    throw new ReverseGeocodeError('좌표를 주소로 바꾸지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  if (response.status === 401 || response.status === 403) {
    throw new ReverseGeocodeError('네이버 역지오코딩 API 구독이 필요합니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'not_subscribed');
  }
  if (!response.ok) {
    throw new ReverseGeocodeError('좌표를 주소로 바꾸지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ReverseGeocodeError('좌표를 주소로 바꾸지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'unavailable');
  }

  const status = payload && typeof payload === 'object' ? (payload as { status?: { code?: unknown } }).status : undefined;
  const code = status && typeof status === 'object' ? Number(status.code) : Number.NaN;
  if (code !== 0) {
    throw new ReverseGeocodeError('이 좌표의 주소를 찾지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'not_found');
  }

  const composed = composeReverseAddress(payload);
  if (!composed) {
    throw new ReverseGeocodeError('이 좌표의 주소를 찾지 못했습니다. 좌표는 유지되며 주소는 직접 입력할 수 있습니다.', 'not_found');
  }
  return composed;
}
