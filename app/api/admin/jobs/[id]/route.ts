import { adminError, requireAdmin } from '@/lib/admin/http';
import { parseFieldJobInput } from '@/lib/admin/projection';
import { JobLifecycleError, softDeleteFieldJob } from '@/lib/admin/jobLifecycle';
import { isFieldDatabaseConfigured, updateFieldJob } from '@/lib/admin/repository';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;

  if (!isFieldDatabaseConfigured()) {
    return adminError('데이터베이스가 연결되지 않아 현장을 수정하지 않았습니다.', 503);
  }

  try {
    const { id } = await context.params;
    const result = await updateFieldJob(id, parseFieldJobInput(await request.json()), {
      staffId: auth.actor.staffId,
      name: auth.actor.name,
    });
    return NextResponse.json({ ok: true, job: result.job, warnings: result.warnings });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '현장을 수정하지 못했습니다.', 400);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (auth.actor.role !== 'owner') return adminError('삭제와 복구는 대표만 할 수 있습니다.', 403);

  if (!isFieldDatabaseConfigured()) {
    return adminError('데이터베이스가 연결되지 않아 현장을 삭제하지 않았습니다.', 503);
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({})) as { reason?: string; siteName?: string; voidSettlement?: boolean };
    // 현장 행만 논리 삭제합니다. Storage의 사진 파일은 지우지 않습니다.
    await softDeleteFieldJob({
      jobId: id,
      reason: String(body.reason ?? ''),
      siteName: String(body.siteName ?? ''),
      actorName: auth.actor.name,
      actorRole: auth.actor.role,
      voidSettlement: body.voidSettlement === true,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof JobLifecycleError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '현장을 삭제하지 못했습니다.', 400);
  }
}
