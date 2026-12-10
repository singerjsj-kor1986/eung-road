export interface TimedJob {
  id?: string | null;
  siteName: string;
  workDate: string;
  startTime: string | null;
  endTime: string | null;
  workOrder: number;
}

export function clockMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{2}):(\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function normalizeClock(value: string | null | undefined): string | null {
  const minutes = clockMinutes(value);
  if (minutes === null || !value) return null;
  const match = value.match(/^(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : null;
}

/** 같은 날짜의 작업 시간이 겹치는 현장. 겹침은 경고이며 저장을 막지 않습니다. */
export function findTimeOverlaps(jobs: TimedJob[], candidate: TimedJob): string[] {
  const start = clockMinutes(candidate.startTime);
  const end = clockMinutes(candidate.endTime);
  if (start === null || end === null || start >= end) return [];
  return jobs.flatMap((job) => {
    if (candidate.id && job.id === candidate.id) return [];
    if (job.workDate !== candidate.workDate) return [];
    const otherStart = clockMinutes(job.startTime);
    const otherEnd = clockMinutes(job.endTime);
    if (otherStart === null || otherEnd === null || otherStart >= otherEnd) return [];
    if (start < otherEnd && otherStart < end) {
      return [`${job.workOrder}차 ${job.siteName} 현장과 ${candidate.startTime}–${candidate.endTime} 작업 시간이 겹칩니다. 시간은 한국 표준시이며, 겹쳐도 저장됩니다.`];
    }
    return [];
  });
}

export function compareJobs(
  a: { workDate: string; workOrder: number; createdAt: string },
  b: { workDate: string; workOrder: number; createdAt: string },
): number {
  return a.workDate.localeCompare(b.workDate) || a.workOrder - b.workOrder || a.createdAt.localeCompare(b.createdAt);
}
