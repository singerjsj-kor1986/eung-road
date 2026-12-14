import { NextResponse } from 'next/server';
import { adminError, requireAdmin } from '@/lib/admin/http';
import { isFieldDatabaseConfigured, listFieldJobs } from '@/lib/admin/repository';
import {
  getPerformance,
  listPerformanceSummaries,
  PERFORMANCE_SQL_HINT,
  PerformanceLineInput,
  PerformanceStoreError,
  savePerformance,
} from '@/lib/admin/performance';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않았습니다.', 503);

  try {
    const url = new URL(request.url);
    const jobId = url.searchParams.get('jobId')?.trim() ?? '';
    if (jobId) {
      try {
        const record = await getPerformance(jobId);
        return NextResponse.json({ ok: true, ready: true, record });
      } catch (error) {
        if (error instanceof PerformanceStoreError && error.message === PERFORMANCE_SQL_HINT) {
          return NextResponse.json({ ok: true, ready: false, record: null });
        }
        throw error;
      }
    }
    const date = url.searchParams.get('date')?.trim() ?? '';
    const jobs = (await listFieldJobs()).filter((job) => !date || job.workDate === date);
    const listed = await listPerformanceSummaries();
    return NextResponse.json({ ok: true, ready: listed.ready, jobs, summaries: listed.summaries });
  } catch (error) {
    if (error instanceof PerformanceStoreError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '시공 실적을 불러오지 못했습니다.', 500);
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin(request);
  if ('error' in auth && auth.error) return auth.error;
  if (!isFieldDatabaseConfigured()) return adminError('데이터베이스가 연결되지 않아 시공 실적을 저장하지 않았습니다.', 503);

  try {
    const body = (await request.json()) as {
      jobId?: string;
      action?: 'draft' | 'revise' | 'complete';
      note?: string;
      lines?: PerformanceLineInput[];
    };
    if (body.action !== 'draft' && body.action !== 'revise' && body.action !== 'complete') {
      return adminError('임시저장, 실적 수정, 시공 완료 중 하나를 선택하세요.', 400);
    }
    const record = await savePerformance({
      jobId: String(body.jobId ?? ''),
      action: body.action,
      note: String(body.note ?? ''),
      lines: Array.isArray(body.lines) ? body.lines : [],
      staffId: auth.actor.staffId,
    });
    return NextResponse.json({ ok: true, record });
  } catch (error) {
    if (error instanceof PerformanceStoreError) return adminError(error.message, error.status);
    return adminError(error instanceof Error ? error.message : '시공 실적을 저장하지 못했습니다.', 400);
  }
}
