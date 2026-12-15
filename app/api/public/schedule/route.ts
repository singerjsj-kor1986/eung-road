import { NextResponse } from 'next/server';
import { scheduledDates } from '@/lib/admin/jobPeriod';
import { toPublicSchedule } from '@/lib/admin/projection';
import { isFieldDatabaseConfigured, listFieldJobs } from '@/lib/admin/repository';
import { ActiveScheduleStatus } from '@/lib/schedule/types';
import { getKoreaTodayKey } from '@/lib/schedule/utils';

export const dynamic = 'force-dynamic';

const PUBLIC_STATUSES = new Set<ActiveScheduleStatus>(['available', 'scheduled', 'coordinating', 'closed']);

/** 홈페이지용 일정. 공개 일정은 날짜, 시·군·구, 상태만 반환합니다. 비공개 현장은 날짜만 반환합니다. */
export async function GET() {
  if (!isFieldDatabaseConfigured()) {
    return NextResponse.json(
      { connected: false, items: [], privateDates: [], error: '데이터베이스에 연결하지 못했습니다.' },
      { status: 503 }
    );
  }

  try {
    const jobs = await listFieldJobs();
    const today = getKoreaTodayKey();
    const items = jobs.flatMap((job) => {
      if (!job.isPublic || !PUBLIC_STATUSES.has(job.status)) return [];
      return scheduledDates(job.workDate, job.endDate, job.excludedDates).flatMap((date) => {
        const projected = toPublicSchedule({ ...job, workDate: date });
        if (!projected || !PUBLIC_STATUSES.has(projected.status)) return [];
        return [{
          id: projected.id,
          date,
          region: projected.region,
          status: projected.status,
        }];
      });
    });
    items.sort((a, b) => a.date.localeCompare(b.date) || a.region.localeCompare(b.region, 'ko'));

    const publicDates = new Set(items.map((item) => item.date));
    const privateDates = [...new Set(
      jobs.flatMap((job) => {
        if (!PUBLIC_STATUSES.has(job.status)) return [];
        return scheduledDates(job.workDate, job.endDate, job.excludedDates).filter((date) => date >= today && !publicDates.has(date));
      })
    )].sort();

    return NextResponse.json({ connected: true, items, privateDates }, {
      headers: { 'Cache-Control': 'public, max-age=20, stale-while-revalidate=40' },
    });
  } catch {
    return NextResponse.json(
      { connected: false, items: [], privateDates: [], error: '일정 정보를 불러오지 못했습니다.' },
      { status: 500 }
    );
  }
}
