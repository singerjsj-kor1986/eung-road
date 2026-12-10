import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured } from '@/lib/admin/repository';
import { deleteFieldPhoto, updateFieldPhoto } from '@/lib/admin/photos';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않아 사진을 수정하지 않았습니다.', 503);

  try {
    const { id } = await context.params;
    const body = await request.json() as { phase?: unknown; memo?: unknown; capturedAt?: unknown };
    const photo = await updateFieldPhoto(id, {
      phase: String(body.phase ?? ''),
      memo: String(body.memo ?? ''),
      capturedAt: String(body.capturedAt ?? ''),
    });
    return NextResponse.json({ ok: true, photo });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '사진을 수정하지 못했습니다.', 400);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않아 사진을 삭제하지 않았습니다.', 503);

  try {
    const { id } = await context.params;
    await deleteFieldPhoto(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '사진을 삭제하지 못했습니다.', 400);
  }
}
