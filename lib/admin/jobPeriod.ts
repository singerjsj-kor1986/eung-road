const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** 달력 계산 상한. 7일·30일 제한이 아니라 잘못된 날짜로 일정이 끝없이 늘어나는 것을 막습니다. */
export const MAX_PERIOD_DAYS = 3660;

export function isDateKey(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 시작일로부터 1년 뒤의 같은 달·일. 2월 29일이면 이듬해 2월 28일까지입니다. */
export function oneYearEnd(start: string): string {
  const [year, month, day] = start.split('-').map(Number);
  const anniversary = new Date(Date.UTC(year + 1, month - 1, day));
  if (anniversary.getUTCMonth() === month - 1) return anniversary.toISOString().slice(0, 10);
  return new Date(Date.UTC(year + 1, month, 0)).toISOString().slice(0, 10);
}

export function withinOneYear(start: string, end: string): boolean {
  return isDateKey(start) && isDateKey(end) && end >= start && end <= oneYearEnd(start);
}

export function recentRange(today: string, days: number): { from: string; to: string } {
  return { from: addDays(today, 1 - days), to: today };
}

export function currentMonthRange(today: string): { from: string; to: string } {
  const [year, month] = today.split('-').map(Number);
  return {
    from: `${today.slice(0, 8)}01`,
    to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

export function inclusiveDays(start: string, end: string): number {
  const [ys, ms, ds] = start.split('-').map(Number);
  const [ye, me, de] = end.split('-').map(Number);
  return Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86400000) + 1;
}

export function normalizePeriod(start: string, end: string, excluded: string[]) {
  if (!isDateKey(start)) throw new Error('시공 시작일을 선택하세요.');
  const finish = end && isDateKey(end) ? end : start;
  if (finish < start) throw new Error('종료일은 시작일보다 이전일 수 없습니다.');
  const spanDays = inclusiveDays(start, finish);
  if (spanDays > MAX_PERIOD_DAYS) throw new Error('시공 기간이 너무 깁니다. 시작일과 종료일을 확인하세요.');
  const excludedDates = [...new Set(excluded.filter((date) => isDateKey(date) && date >= start && date <= finish))].sort();
  return { start, end: finish, excludedDates, spanDays, workDays: spanDays - excludedDates.length };
}

/** 시작일부터 종료일까지 시공 제외일을 뺀 날짜. 종료일이 없으면 시작일 하루입니다. */
export function scheduledDates(start: string, end?: string | null, excluded?: string[] | null): string[] {
  if (!isDateKey(start)) return [];
  const finish = end && isDateKey(end) && end >= start ? end : start;
  const skip = new Set((excluded ?? []).filter(isDateKey));
  const span = Math.min(inclusiveDays(start, finish), MAX_PERIOD_DAYS);
  const dates: string[] = [];
  let cursor = start;
  for (let index = 0; index < span; index += 1) {
    if (!skip.has(cursor)) dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function coversDate(start: string, end: string | null | undefined, excluded: string[] | null | undefined, date: string): boolean {
  return scheduledDates(start, end, excluded).includes(date);
}
