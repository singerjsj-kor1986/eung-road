import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { parseFieldJobInput } from '@/lib/admin/projection';
import { createFieldJob, isFieldDatabaseConfigured, listFieldJobs, supportsWorkOrder } from '@/lib/admin/repository';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;

  try {
    const jobs = await listFieldJobs();
    return NextResponse.json({
      ok: true,
      configured: isFieldDatabaseConfigured(),
      orderReady: await supportsWorkOrder(),
      jobs,
    });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '현장 목록을 불러오지 못했습니다.', 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;

  if (!isFieldDatabaseConfigured()) {
    return adminError('데이터베이스가 연결되지 않아 현장을 저장하지 않았습니다.', 503);
  }

  try {
    const result = await createFieldJob(parseFieldJobInput(await request.json()), {
      staffId: auth.actor.staffId,
      name: auth.actor.name,
    });
    return NextResponse.json({ ok: true, job: result.job, warnings: result.warnings }, { status: 201 });
  } catch (error) {
    return adminError(error instanceof Error ? error.message : '현장을 저장하지 못했습니다.', 400);
  }
}
