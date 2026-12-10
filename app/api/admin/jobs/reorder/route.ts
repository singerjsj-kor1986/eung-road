import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured, moveWorkOrder } from '@/lib/admin/repository';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) {
    return adminError('데이터베이스가 연결되지 않아 순서를 바꾸지 않았습니다.', 503);
  }

  try {
    const body = await request.json() as { id?: unknown; direction?: unknown };
    const direction = body.direction === 'up' || body.direction === 'down' ? body.direction : null;
    if (!direction) return adminError('작업 순서를 확인할 수 없습니다.', 400);
    const result = await moveWorkOrder(String(body.id ?? ''), direction);
    return NextResponse.json({ ok: true, job: result.job, warnings: result.warnings });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '작업 순서를 바꾸지 못했습니다.', 400);
  }
}
