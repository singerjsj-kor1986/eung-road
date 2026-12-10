import { NextResponse } from 'next/server';
import { toPublicSchedule } from '@/lib/admin/projection';
import { isFieldDatabaseConfigured, listFieldJobs } from '@/lib/admin/repository';
import { ActiveScheduleStatus } from '@/lib/schedule/types';

export const dynamic = 'force-dynamic';

const PUBLIC_STATUSES = new Set<ActiveScheduleStatus>(['available', 'scheduled', 'coordinating', 'closed']);

/** 홈페이지용 일정. 날짜, 시·군·구, 상태 외의 필드는 응답에 포함하지 않습니다. */
export async function GET() {
  if (!isFieldDatabaseConfigured()) {
    return NextResponse.json(
      { connected: false, items: [], error: '데이터베이스에 연결하지 못했습니다.' },
      { status: 503 }
    );
  }

  try {
    const jobs = await listFieldJobs();
    const items = jobs.flatMap((job) => {
      const projected = toPublicSchedule(job);
      if (!projected || !PUBLIC_STATUSES.has(projected.status)) return [];
      return [{
        id: projected.id,
        date: projected.date.slice(0, 10),
        region: projected.region,
        status: projected.status,
      }];
    });
    items.sort((a, b) => a.date.localeCompare(b.date) || a.region.localeCompare(b.region, 'ko'));
    return NextResponse.json({ connected: true, items });
  } catch {
    return NextResponse.json(
      { connected: false, items: [], error: '일정 정보를 불러오지 못했습니다.' },
      { status: 500 }
    );
  }
}
