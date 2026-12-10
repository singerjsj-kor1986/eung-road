const ALLOWED_HOSTS = new Set([
  'map.naver.com',
  'm.map.naver.com',
  'naver.me',
]);

/** 네이버 지역검색 좌표를 지도 링크용 경위도로 바꿉니다. 한국 범위가 아니면 링크를 만들지 않습니다. */
export function naverMapPoint(mapx?: string | null, mapy?: string | null): { lng: number; lat: number } | null {
  const rawX = Number(mapx);
  const rawY = Number(mapy);
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
  const lng = Math.abs(rawX) > 1000 ? rawX / 1e7 : rawX;
  const lat = Math.abs(rawY) > 1000 ? rawY / 1e7 : rawY;
  if (lat < 33 || lat > 39.5 || lng < 124 || lng > 132.5) return null;
  return { lng, lat };
}

export function naverMapOpenUrl(query: string): string {
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

export function naverDirectionsUrl(query: string, mapx?: string | null, mapy?: string | null): string {
  const point = naverMapPoint(mapx, mapy);
  if (!point) {
    return `https://map.naver.com/p/directions/-/-/${encodeURIComponent(query)}/car`;
  }
  return `https://map.naver.com/p/directions/-/${point.lng},${point.lat},${encodeURIComponent(query)}/-/car`;
}

/** 붙여넣은 문자열이 네이버 지도 링크인지 확인합니다. 다른 주소는 저장하지 않습니다. */
export function parseNaverMapUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('네이버 지도 링크 형식이 아닙니다.');
  }

  if (url.protocol !== 'https:') {
    throw new Error('네이버 지도 링크는 https 주소만 등록할 수 있습니다.');
  }

  const host = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error('map.naver.com 또는 naver.me 링크만 등록할 수 있습니다.');
  }

  return url.toString();
}
