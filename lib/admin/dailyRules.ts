export const REVIEW_ACCURACY_M = 100;
export const REVIEW_DISTANCE_M = 1000;
export const REVIEW_LONG_MS = 12 * 60 * 60 * 1000;

export type ShiftStatus = 'working' | 'pending' | 'review' | 'approved' | 'rejected';
export type LocationResult = 'ok' | 'failed' | 'denied';

export const SHIFT_STATUS_LABEL: Record<ShiftStatus, string> = {
  working: '근무 중',
  pending: '승인 대기',
  review: '확인 필요',
  approved: '승인 완료',
  rejected: '반려',
};

export function koreaDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function koreaMonthKey(date: Date): string {
  return koreaDateKey(date).slice(0, 7);
}

export function koreaDateTimeLocal(iso: string | null): string {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}`;
}

export function formatKoreaTime(iso: string | null): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatElapsed(ms: number | null): string {
  if (ms == null || ms < 0) return '';
  const minutes = Math.floor(ms / 60000);
  return `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
}

export function elapsedMs(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

export function collectReviewFlags(input: {
  clockInLocation: LocationResult;
  clockOutLocation: LocationResult | null;
  clockInAccuracy: number | null;
  clockOutAccuracy: number | null;
  distanceM: number | null;
  elapsed: number | null;
  missingOut: boolean;
}): string[] {
  const flags: string[] = [];
  if (input.clockInLocation === 'failed' || input.clockOutLocation === 'failed') flags.push('GPS 측정 실패');
  if (input.clockInLocation === 'denied' || input.clockOutLocation === 'denied') flags.push('위치 권한 거부');
  const accuracy = Math.max(input.clockInAccuracy ?? 0, input.clockOutAccuracy ?? 0);
  if (accuracy > REVIEW_ACCURACY_M) flags.push('GPS 오차 반경 과다');
  if (input.distanceM != null && input.distanceM > REVIEW_DISTANCE_M) flags.push('등록 현장과의 위치 차이');
  if (input.missingOut) flags.push('퇴근 미기록');
  if (input.elapsed != null && input.elapsed > REVIEW_LONG_MS) flags.push('비정상적으로 긴 근무시간');
  return flags;
}

export function statusAfterClose(flags: string[]): 'pending' | 'review' {
  return flags.length > 0 ? 'review' : 'pending';
}

/** 퇴근 시각, 승인자, 승인 시각이 모두 있어야 승인 완료입니다. */
export function approvalAllowed(input: { clockOutAt: string | null; approvedBy: string; approvedAt: string | null }): boolean {
  return Boolean(input.clockOutAt && input.approvedBy.trim() && input.approvedAt);
}

/** 관리자 수정은 승인 완료로 남지 않고, 승인자와 승인 시각을 비웁니다. */
export function managerEditResult(hasClockOut: boolean, flags: string[]): {
  status: 'working' | 'pending' | 'review';
  approvedBy: '';
  approvedAt: null;
} {
  return {
    status: hasClockOut ? statusAfterClose(flags) : 'working',
    approvedBy: '',
    approvedAt: null,
  };
}

export function countsAsConfirmed(status: ShiftStatus): boolean {
  return status === 'approved';
}

/** 퇴근 후 3일 이상 승인이나 반려가 없으면 장기 미승인입니다. 기록은 지우거나 자동 승인하지 않습니다. */
export function isLongPending(status: ShiftStatus, workDate: string, today = koreaDateKey(new Date())): boolean {
  if (status !== 'pending' && status !== 'review') return false;
  const start = Date.parse(`${workDate}T00:00:00+09:00`);
  const now = Date.parse(`${today}T00:00:00+09:00`);
  if (!Number.isFinite(start) || !Number.isFinite(now)) return false;
  return now - start >= 3 * 24 * 60 * 60 * 1000;
}

export interface MonthShift {
  workerId: string;
  workDate: string;
  status: ShiftStatus;
  elapsed: number | null;
}

export interface MonthSummary {
  people: number;
  confirmedDays: number;
  confirmedElapsedMs: number;
  approved: number;
  pending: number;
  review: number;
  rejected: number;
}

/** 확정 일수와 시간은 승인 완료만, 근무 시작일 기준, 같은 사람·같은 날은 하루로 셉니다. */
export function summarizeMonth(rows: MonthShift[], month: string): MonthSummary {
  const inMonth = rows.filter((row) => row.workDate.startsWith(month));
  const approved = inMonth.filter((row) => row.status === 'approved');
  const dayKeys = new Set(approved.map((row) => `${row.workerId}|${row.workDate}`));
  const people = new Set(approved.map((row) => row.workerId));
  return {
    people: people.size,
    confirmedDays: dayKeys.size,
    confirmedElapsedMs: approved.reduce((sum, row) => sum + (row.elapsed ?? 0), 0),
    approved: approved.length,
    pending: inMonth.filter((row) => row.status === 'pending').length,
    review: inMonth.filter((row) => row.status === 'review').length,
    rejected: inMonth.filter((row) => row.status === 'rejected').length,
  };
}

export function decideClock(input: { hasOpen: boolean; closedToday: boolean; action: 'in' | 'out' }):
  | 'in' | 'out' | 'need-in' | 'already-in' | 'already-done' {
  if (input.action === 'in') {
    if (input.hasOpen) return 'already-in';
    if (input.closedToday) return 'already-done';
    return 'in';
  }
  if (!input.hasOpen) return input.closedToday ? 'already-done' : 'need-in';
  return 'out';
}

export function attentionLabels(input: {
  stored: string;
  status: ShiftStatus;
  workDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  now: Date;
  clockInLocation: LocationResult;
  clockOutLocation: LocationResult | null;
  clockInAccuracy: number | null;
  clockOutAccuracy: number | null;
  distanceM: number | null;
}): string[] {
  const stored = input.stored.split(' · ').map((item) => item.trim()).filter(Boolean);
  const missingOut = !input.clockOutAt && koreaDateKey(input.now) > input.workDate;
  const elapsed = input.clockOutAt
    ? elapsedMs(input.clockInAt, input.clockOutAt)
    : (input.now.getTime() - new Date(input.clockInAt).getTime());
  const live = collectReviewFlags({
    clockInLocation: input.clockInLocation,
    clockOutLocation: input.clockOutLocation,
    clockInAccuracy: input.clockInAccuracy,
    clockOutAccuracy: input.clockOutAccuracy,
    distanceM: input.distanceM,
    elapsed: input.status === 'working' || input.clockOutAt ? elapsed : null,
    missingOut,
  });
  return [...new Set([...stored, ...live])];
}

export function maskAccount(last4: string): string {
  return last4 ? `****${last4}` : '';
}

const hasCoord = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** 위도·경도는 둘 다 있거나 둘 다 없어야 하고, 현장 좌표와 같은 한국 범위만 저장합니다. */
export function cleanGps(latitude: unknown, longitude: unknown, accuracy: unknown): {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  location: LocationResult;
} {
  const latPresent = latitude !== undefined && latitude !== null && latitude !== '';
  const lngPresent = longitude !== undefined && longitude !== null && longitude !== '';
  if (latPresent !== lngPresent) {
    return { latitude: null, longitude: null, accuracy: null, location: 'failed' };
  }
  const acc = typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null;
  if (acc != null && (acc < 0 || acc > 100000)) {
    return { latitude: null, longitude: null, accuracy: null, location: 'failed' };
  }
  if (!latPresent && !lngPresent) {
    return { latitude: null, longitude: null, accuracy: null, location: 'failed' };
  }
  if (!hasCoord(latitude) || !hasCoord(longitude) || latitude < 33 || latitude > 39.5 || longitude < 124 || longitude > 132.5) {
    return { latitude: null, longitude: null, accuracy: null, location: 'failed' };
  }
  return { latitude, longitude, accuracy: acc, location: 'ok' };
}

/** 음수이거나 지구 둘레를 넘는 거리는 저장하지 않습니다. */
export function cleanDistance(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value < 0 || value > 20000000) return null;
  return Math.round(value);
}

export function locationFromClient(value: unknown, gps: { location: LocationResult }): LocationResult {
  if (value === 'denied') return 'denied';
  if (value === 'failed') return 'failed';
  return gps.location;
}
