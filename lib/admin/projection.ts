import { extractSiGunGu } from '@/lib/schedule/utils';
import { ActiveScheduleStatus } from '@/lib/schedule/types';
import { FieldJob, FieldJobInput, PublicScheduleItem, WorkMethod, WORK_METHODS } from './types';
import { parseNaverMapUrl } from './naverMap';
import { normalizeClock } from './scheduleOrder';

const STATUSES = new Set<ActiveScheduleStatus>(['available', 'scheduled', 'coordinating', 'closed']);
const METHODS = new Set<WorkMethod>(WORK_METHODS.map((item) => item.id));

export function normalizeRegion(raw: string): string {
  const region = extractSiGunGu(raw);
  if (!region) {
    throw new Error('시공 지역은 시·군·구까지 입력하세요. 예: 경기도 용인시 기흥구');
  }
  return region;
}

export function parseFieldJobInput(body: unknown): FieldJobInput {
  if (!body || typeof body !== 'object') {
    throw new Error('요청 형식이 올바르지 않습니다.');
  }
  const input = body as Record<string, unknown>;
  const workDate = String(input.workDate ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) {
    throw new Error('시공 날짜를 선택하세요.');
  }

  const siteName = String(input.siteName ?? '').trim();
  if (!siteName || siteName.length > 80) {
    throw new Error('현장명을 80자 이내로 입력하세요.');
  }

  const method = String(input.method ?? '') as WorkMethod;
  if (!METHODS.has(method)) {
    throw new Error('시공 공법을 선택하세요.');
  }

  const status = String(input.status ?? '') as ActiveScheduleStatus;
  if (!STATUSES.has(status)) {
    throw new Error('일정 상태를 선택하세요.');
  }

  const addressDetail = String(input.addressDetail ?? '').trim();
  if (addressDetail.length > 200) {
    throw new Error('상세 주소는 200자 이내로 입력하세요.');
  }

  const internalMemo = String(input.internalMemo ?? '').trim();
  if (internalMemo.length > 2000) {
    throw new Error('내부 메모는 2000자 이내로 입력하세요.');
  }

  const startTime = parseOptionalClock(input.startTime);
  const endTime = parseOptionalClock(input.endTime);
  if ((startTime && !endTime) || (!startTime && endTime)) {
    throw new Error('시작 시간과 종료 시간을 함께 입력하거나 둘 다 비워 두세요.');
  }
  if (startTime && endTime && startTime >= endTime) {
    throw new Error('종료 시간은 시작 시간보다 늦어야 합니다.');
  }

  const orderRaw = input.workOrder;
  const workOrder = orderRaw === '' || orderRaw === null || orderRaw === undefined ? 0 : Number(orderRaw);
  if (!Number.isInteger(workOrder) || workOrder < 0 || workOrder > 30) {
    throw new Error('작업 순서는 1차부터 30차 사이로 입력하세요.');
  }

  return {
    workDate,
    region: normalizeRegion(String(input.region ?? '')),
    addressDetail,
    siteName,
    method,
    status,
    naverMapUrl: parseNaverMapUrl(String(input.naverMapUrl ?? '')) ?? '',
    internalMemo,
    isPublic: Boolean(input.isPublic),
    startTime: startTime ?? '',
    endTime: endTime ?? '',
    workOrder,
  };
}

function parseOptionalClock(value: unknown): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const clock = normalizeClock(text);
  if (!clock) throw new Error('시간은 00:00부터 23:59까지 입력하세요.');
  return clock;
}

/** 공개 홈으로 나갈 수 있는 필드만 남깁니다. 비공개 현장은 제외합니다. */
export function toPublicSchedule(job: FieldJob): PublicScheduleItem | null {
  if (!job.isPublic) return null;
  const region = extractSiGunGu(job.region);
  if (!region) return null;
  return {
    id: job.id,
    date: job.workDate,
    region,
    status: job.status,
  };
}
