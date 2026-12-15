import { NextResponse } from 'next/server';
import { adminError, requireAdmin, requireManager } from '@/lib/admin/http';
import { JobLifecycleError, reopenFieldJob, restoreFieldJob, softDeleteFieldJob } from '@/lib/admin/jobLifecycle';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const body = await request.json() as { action?: string; reason?: string; siteName?: string; voidSettlement?: boolean };
    const { id } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return adminError('현장을 찾지 못했습니다.', 404);
    const action = String(body.action ?? '');
    const reason = String(body.reason ?? '');

    if (action === 'reopen') {
      const auth = await requireManager(request);
      if (auth.error) return auth.error;
      await reopenFieldJob({
        jobId: id,
        reason,
        actorName: auth.actor.name,
        actorRole: auth.actor.role,
        voidSettlement: body.voidSettlement === true,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'delete' || action === 'restore') {
      const auth = await requireAdmin(request);
      if ('error' in auth && auth.error) return auth.error;
      if (auth.actor.role !== 'owner') return adminError('삭제와 복구는 대표만 할 수 있습니다.', 403);
      if (action === 'delete') {
        await softDeleteFieldJob({
          jobId: id,
          reason,
          siteName: String(body.siteName ?? ''),
          actorName: auth.actor.name,
          actorRole: auth.actor.role,
          voidSettlement: body.voidSettlement === true,
        });
      } else {
        await restoreFieldJob({
          jobId: id,
          reason,
          actorName: auth.actor.name,
          actorRole: auth.actor.role,
        });
      }
      return NextResponse.json({ ok: true });
    }

    return adminError('요청한 현장 작업을 찾을 수 없습니다.', 400);
  } catch (error) {
    if (error instanceof JobLifecycleError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '현장 상태를 바꾸지 못했습니다.', 400);
  }
}
