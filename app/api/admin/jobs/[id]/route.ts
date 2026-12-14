import { adminError, requireAdmin } from '@/lib/admin/http';
import { parseFieldJobInput } from '@/lib/admin/projection';
import { jobDeletionBlock } from '@/lib/admin/billing';
import { deletePhotosForJob } from '@/lib/admin/photos';
import { deleteFieldJob, isFieldDatabaseConfigured, updateFieldJob } from '@/lib/admin/repository';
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

  if (!isFieldDatabaseConfigured()) {
    return adminError('데이터베이스가 연결되지 않아 현장을 삭제하지 않았습니다.', 503);
  }

  try {
    const { id } = await context.params;
    const blocked = await jobDeletionBlock(id);
    if (blocked) return adminError(blocked, 400);
    await deletePhotosForJob(id);
    await deleteFieldJob(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '현장을 삭제하지 못했습니다.', 400);
  }
}
