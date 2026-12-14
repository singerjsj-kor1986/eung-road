import { extractSiGunGu } from '@/lib/schedule/utils';
import { ActiveScheduleStatus } from '@/lib/schedule/types';
import { inKorea } from './geo';
import { normalizePeriod } from './jobPeriod';
import { FieldJob, FieldJobInput, PublicScheduleItem } from './types';
import { normalizeWorkItems, primaryWorkMethod } from './workItems';
import { parseNaverMapUrl } from './naverMap';
import { normalizeClock } from './scheduleOrder';

const STATUSES = new Set<ActiveScheduleStatus>(['available', 'scheduled', 'coordinating', 'closed']);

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
  const excludedRaw = Array.isArray(input.excludedDates) ? input.excludedDates.map((date) => String(date)) : [];
  let period;
  try {
    period = normalizePeriod(workDate, String(input.endDate ?? ''), excludedRaw);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : '시공 기간을 확인하세요.');
  }

  const siteName = String(input.siteName ?? '').trim();
  if (!siteName || siteName.length > 80) {
    throw new Error('현장명을 80자 이내로 입력하세요.');
  }

  const clientName = String(input.clientName ?? '').trim();
  if (clientName.length > 80) throw new Error('업체명 또는 담당자명은 80자 이내로 입력하세요.');
  const contactPhone = String(input.contactPhone ?? '').trim();
  if (contactPhone && !/^[0-9+\-\s]{8,20}$/.test(contactPhone)) {
    throw new Error('연락처는 숫자 8자 이상 20자 이하로 입력하세요.');
  }

  const rawItems = Array.isArray(input.workItems)
    ? input.workItems.map((item) => String(item))
    : [String(input.siteMethod ?? input.method ?? '')];
  const workItems = normalizeWorkItems(rawItems);
  if (workItems.length === 0) throw new Error('시공 항목을 하나 이상 선택하세요.');
  const method = primaryWorkMethod(workItems);
  const siteMethod = workItems[0];
  const methodDetail = workItems.includes('other') ? String(input.methodDetail ?? '').trim() : '';
  if (methodDetail.length > 80) throw new Error('기타 항목은 80자 이내로 입력하세요.');

  const status = String(input.status ?? '') as ActiveScheduleStatus;
  if (!STATUSES.has(status)) {
    throw new Error('일정 상태를 선택하세요.');
  }

  const addressDetail = String(input.addressDetail ?? '').trim();
  if (addressDetail.length > 200) {
    throw new Error('현장 위치는 200자 이내로 입력하세요.');
  }
  const locationNote = String(input.locationNote ?? '').trim();
  if (locationNote.length > 80) throw new Error('상세 위치는 80자 이내로 입력하세요.');
  const latitude = parseOptionalCoord(input.latitude);
  const longitude = parseOptionalCoord(input.longitude);
  if ((latitude == null) !== (longitude == null)) throw new Error('위도와 경도를 함께 입력하세요.');
  if (latitude != null && longitude != null && !inKorea(latitude, longitude)) {
    throw new Error('위치 좌표는 한국 범위만 저장할 수 있습니다.');
  }
  const locationAccuracyM = parseOptionalAccuracy(input.locationAccuracyM);
  const regionSource = String(input.region ?? '').trim() || addressDetail;
  let region = '';
  try {
    region = normalizeRegion(regionSource);
  } catch {
    throw new Error('현장 위치에 시·군·구를 포함하세요. 예: 경상북도 고령군 대가야읍');
  }

  const internalMemo = String(input.internalMemo ?? '').trim();
  if (internalMemo.length > 2000) {
    throw new Error('현장 특이사항은 2000자 이내로 입력하세요.');
  }

  const startTime = parseOptionalClock(input.startTime);
  const endTime = parseOptionalClock(input.endTime);
  if (startTime && endTime && startTime >= endTime) {
    throw new Error('종료 시간은 시작 시간보다 늦어야 합니다.');
  }

  const orderRaw = input.workOrder;
  const workOrder = orderRaw === '' || orderRaw === null || orderRaw === undefined ? 0 : Number(orderRaw);
  if (!Number.isInteger(workOrder) || workOrder < 0 || workOrder > 30) {
    throw new Error('작업 순서는 1차부터 30차 사이로 입력하세요.');
  }

  return {
    workDate: period.start,
    endDate: period.end,
    excludedDates: period.excludedDates,
    region,
    addressDetail,
    locationNote,
    latitude,
    longitude,
    locationAccuracyM,
    siteName,
    clientName,
    contactPhone,
    method,
    workItems,
    siteMethod,
    methodDetail,
    status,
    naverMapUrl: parseNaverMapUrl(String(input.naverMapUrl ?? '')) ?? '',
    internalMemo,
    isPublic: Boolean(input.isPublic),
    startTime: startTime ?? '',
    endTime: endTime ?? '',
    workOrder,
  };
}

function parseOptionalCoord(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('위치 좌표를 확인하세요.');
  return number;
}

function parseOptionalAccuracy(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 10000) throw new Error('위치 오차 반경을 확인하세요.');
  return number;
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
