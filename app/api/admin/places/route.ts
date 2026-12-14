import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isNaverSearchConfigured, searchNaverLocal } from '@/lib/admin/naverLocal';

export const dynamic = 'force-dynamic';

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

/** 관리자만 호출하는 네이버 지역검색. 응답은 저장하지 않습니다. */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (auth.error) return auth.error;

  const query = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  if (!query || query.length > 80) {
    return adminError('검색어를 80자 이내로 입력하세요.', 400);
  }

  if (!isNaverSearchConfigured()) {
    return adminError('네이버 지역 검색 인증키가 설정되지 않았습니다. 현장명과 주소는 직접 입력할 수 있습니다.', 503);
  }

  try {
    const items = await searchNaverLocal(query);
    return NextResponse.json({
      ok: true,
      source: '네이버 지역검색',
      items: items.flatMap((item) => {
        const roadAddress = plain(item.roadAddress);
        const address = plain(item.address);
        if (!roadAddress && !address) return [];
        return [{ title: plain(item.title), roadAddress, address }];
      }),
    });
  } catch {
    return adminError('네이버 지역 검색에 연결하지 못했습니다. 현장명과 주소는 직접 입력할 수 있습니다.', 502);
  }
}
