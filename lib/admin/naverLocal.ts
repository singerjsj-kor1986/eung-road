const LOCAL_SEARCH_URL = 'https://naverapihub.apigw.ntruss.com/search/v1/local';

export interface NaverLocalItem {
  title: string;
  link: string;
  category: string;
  description: string;
  address: string;
  roadAddress: string;
  mapx: string;
  mapy: string;
}

export function isNaverSearchConfigured(): boolean {
  return Boolean(process.env.NAVER_SEARCH_CLIENT_ID?.trim() && process.env.NAVER_SEARCH_CLIENT_SECRET?.trim());
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 관리자 검색 요청 한 건만 네이버 지역검색 API로 보냅니다. 결과는 저장하지 않습니다. */
export async function searchNaverLocal(query: string): Promise<NaverLocalItem[]> {
  const clientId = process.env.NAVER_SEARCH_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.NAVER_SEARCH_CLIENT_SECRET?.trim() ?? '';
  if (!clientId || !clientSecret) {
    throw new Error('네이버 지역 검색 인증키가 설정되지 않았습니다.');
  }

  const url = new URL(LOCAL_SEARCH_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('display', '5');
  url.searchParams.set('start', '1');
  url.searchParams.set('sort', 'random');
  url.searchParams.set('format', 'json');

  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      'X-NCP-APIGW-API-KEY-ID': clientId,
      'X-NCP-APIGW-API-KEY': clientSecret,
    },
  });

  if (!response.ok) {
    throw new Error('네이버 지역 검색에 연결하지 못했습니다.');
  }

  const payload = (await response.json()) as { items?: unknown };
  const items = Array.isArray(payload.items) ? payload.items : [];
  return items.slice(0, 5).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const title = asText(row.title);
    if (!title) return [];
    return [{
      title,
      link: asText(row.link),
      category: asText(row.category),
      description: asText(row.description),
      address: asText(row.address),
      roadAddress: asText(row.roadAddress),
      mapx: asText(row.mapx),
      mapy: asText(row.mapy),
    }];
  });
}
