import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured } from '@/lib/admin/repository';
import { fieldPhotoAccessUrl } from '@/lib/admin/photos';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** 파일 본문 대신 비공개 저장소의 짧은 주소로 넘깁니다. */
export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않았습니다.', 503);

  try {
    const { id } = await context.params;
    const variant = new URL(request.url).searchParams.get('variant') ?? 'preview';
    const url = await fieldPhotoAccessUrl(id, variant);
    const response = NextResponse.redirect(url, 302);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '사진 파일을 불러오지 못했습니다.', 400);
  }
}
