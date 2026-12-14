import {
  ActiveScheduleStatus,
  KakaoCalendarEventRaw,
  ScheduleDisplayStatus,
  WorkScheduleItem,
} from './types';

const STATUS_RANK: Record<ActiveScheduleStatus, number> = {
  available: 1,
  scheduled: 2,
  coordinating: 3,
  closed: 4,
};

const KOREAN_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export interface CalendarDayCell {
  dateKey: string;
  year: number;
  month: number; // 1 ~ 12
  day: number;
  dayOfWeek: number; // 0 (일) ~ 6 (토)
  isCurrentMonth: boolean;
  isToday: boolean;
  isPast: boolean;
}

export interface ResolvedDaySchedule {
  dateKey: string;
  status: ScheduleDisplayStatus;
  /** 시·군·구 단위로 정제된 시공 지역 (연동 전 또는 미지정 시 null) */
  displayRegion: string | null;
  item: WorkScheduleItem | null;
}

/**
 * Asia/Seoul 기준 오늘 날짜를 YYYY-MM-DD 형식으로 반환 (SSR/CSR 일관성 보장)
 */
export function getKoreaTodayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function formatDateKey(year: number, month: number, day: number): string {
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function getWeekdayIndex(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function formatKoreanDate(dateKey: string): string {
  const { year, month, day } = parseDateKey(dateKey);
  const weekday = KOREAN_WEEKDAYS[getWeekdayIndex(year, month, day)];
  return `${year}년 ${month}월 ${day}일 (${weekday})`;
}

export function formatShortKoreanDate(dateKey: string): string {
  const { month, day, year } = parseDateKey(dateKey);
  const weekday = KOREAN_WEEKDAYS[getWeekdayIndex(year, month, day)];
  return `${month}월 ${day}일 (${weekday})`;
}

/**
 * 특정 연/월의 6주(또는 5주) 월별 달력 셀 배열 생성
 */
export function buildMonthCalendarCells(
  year: number,
  month: number,
  todayKey: string
): CalendarDayCell[] {
  const firstDayOfWeek = getWeekdayIndex(year, month, 1);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const prevMonthDate = new Date(Date.UTC(year, month - 2, 1));
  const prevYear = prevMonthDate.getUTCFullYear();
  const prevMonth = prevMonthDate.getUTCMonth() + 1;
  const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();

  const nextMonthDate = new Date(Date.UTC(year, month, 1));
  const nextYear = nextMonthDate.getUTCFullYear();
  const nextMonth = nextMonthDate.getUTCMonth() + 1;

  const cells: CalendarDayCell[] = [];

  // 이전 달 빈 칸 채우기
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    const dateKey = formatDateKey(prevYear, prevMonth, day);
    cells.push({
      dateKey,
      year: prevYear,
      month: prevMonth,
      day,
      dayOfWeek: getWeekdayIndex(prevYear, prevMonth, day),
      isCurrentMonth: false,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
    });
  }

  // 현재 달 날짜
  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = formatDateKey(year, month, day);
    cells.push({
      dateKey,
      year,
      month,
      day,
      dayOfWeek: getWeekdayIndex(year, month, day),
      isCurrentMonth: true,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
    });
  }

  // 다음 달 채우기 (7의 배수로 맞춤)
  const remainder = cells.length % 7;
  const trailingCount = remainder === 0 ? 0 : 7 - remainder;
  for (let day = 1; day <= trailingCount; day++) {
    const dateKey = formatDateKey(nextYear, nextMonth, day);
    cells.push({
      dateKey,
      year: nextYear,
      month: nextMonth,
      day,
      dayOfWeek: getWeekdayIndex(nextYear, nextMonth, day),
      isCurrentMonth: false,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
    });
  }

  return cells;
}

/**
 * 주소 문자열에서 개인정보·상세주소를 제외하고 시·군·구 단위까지만 추출합니다.
 * 예: "경기도 용인시 기흥구 보정동 123-4" -> "경기도 용인시 기흥구"
 * 예: "서울특별시 강남구 테헤란로 152" -> "서울특별시 강남구"
 * 예: "강원특별자치도 춘천시 퇴계동" -> "강원특별자치도 춘천시"
 * 예: "경기 화성시 동탄순환대로" -> "경기 화성시"
 */
export function extractSiGunGu(rawRegion?: string | null): string | null {
  if (!rawRegion) return null;
  const cleaned = rawRegion.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const tokens = cleaned.split(' ');
  const kept: string[] = [];

  const SIDO_PATTERN =
    /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(특별시|광역시|특별자치시|특별자치도|도)?$/;
  const SIGUNGU_PATTERN = /^[가-힣]+(시|군|구)$/;

  for (const token of tokens) {
    if (kept.length === 0 && SIDO_PATTERN.test(token)) {
      kept.push(token);
      continue;
    }

    if (SIGUNGU_PATTERN.test(token)) {
      kept.push(token);
      // 구 또는 군이 나오면 시·군·구 단위 완료
      if (token.endsWith('구') || token.endsWith('군')) {
        break;
      }
      // 시 다음에 구가 올 수 있으므로(예: 용인시 기흥구) 한 토큰 더 확인
      continue;
    }

    // 읍·면·동·로·길 등 상세 주소 토큰이 나오면 중단
    if (kept.length > 0) {
      break;
    }
  }

  return kept.length > 0 ? kept.join(' ') : null;
}

/** 달력 칸에 넣을 짧은 시·군·구 이름 */
export function briefRegion(region: string): string {
  const parts = region.split(' ').filter(Boolean);
  if (parts.length >= 2 && parts.at(-1)?.endsWith('구') && parts.at(-2)?.endsWith('시')) {
    return parts.slice(-2).join(' ');
  }
  return parts.at(-1) ?? region;
}

export function uniquePublicRegions(items: { region?: string | null }[]): string[] {
  const seen = new Set<string>();
  const regions: string[] = [];
  for (const item of items) {
    const region = extractSiGunGu(item.region);
    if (!region || seen.has(region)) continue;
    seen.add(region);
    regions.push(region);
  }
  return regions;
}

/** 대표 지역 하나와, 더 있으면 나머지 지역 수 */
export function publicRegionRows(items: { region?: string | null; status: ActiveScheduleStatus }[]): { region: string; status: ActiveScheduleStatus }[] {
  const map = new Map<string, ActiveScheduleStatus>();
  for (const item of items) {
    const region = extractSiGunGu(item.region);
    if (!region) continue;
    const previous = map.get(region);
    if (!previous || STATUS_RANK[item.status] > STATUS_RANK[previous]) map.set(region, item.status);
  }
  return [...map.entries()].map(([region, status]) => ({ region, status }));
}

export function compactRegionLabel(regions: string[]): string | null {
  if (regions.length === 0) return null;
  const name = briefRegion(regions[0]);
  if (regions.length === 1) return name;
  return `${name} 외 ${regions.length - 1}개`;
}

/**
 * 날짜별 최종 표시 상태 및 지역 정보를 계산합니다.
 * - 오늘 이전 날짜: 항상 'past' (지난 날짜, 회색)
 * - 연결 전, 조회 중, 연결 실패: 'unconfirmed' ('일정 확인 필요')
 * - 공개 일정이 있는 날짜: 해당 상태와 시·군·구
 * - 비공개 일정만 있는 날짜: 'coordinating' (지역은 표시하지 않음)
 * - 오늘 이후이면서 등록 현장이 없는 날짜: 'available'
 */
export function resolveDaySchedule(
  dateKey: string,
  todayKey: string,
  itemsByDate: Record<string, WorkScheduleItem>,
  isConnected: boolean,
  privateDates?: ReadonlySet<string>
): ResolvedDaySchedule {
  if (dateKey < todayKey) {
    const pastItem = itemsByDate[dateKey] ?? null;
    return {
      dateKey,
      status: 'past',
      displayRegion: pastItem ? extractSiGunGu(pastItem.region) : null,
      item: pastItem,
    };
  }

  if (!isConnected) {
    return {
      dateKey,
      status: 'unconfirmed',
      displayRegion: null,
      item: null,
    };
  }

  const item = itemsByDate[dateKey] ?? null;
  if (item) {
    return {
      dateKey,
      status: item.status,
      displayRegion: extractSiGunGu(item.region),
      item,
    };
  }

  if (privateDates?.has(dateKey)) {
    return {
      dateKey,
      status: 'coordinating',
      displayRegion: null,
      item: null,
    };
  }

  return {
    dateKey,
    status: 'available',
    displayRegion: null,
    item: null,
  };
}

/**
 * 향후 카카오톡 캘린더 API 이벤트를 내부 WorkScheduleItem으로 변환하는 어댑터
 * 제목/설명의 상태 태그 규칙 예:
 * - [마감] -> closed
 * - [조율] -> coordinating
 * - [가능] -> available
 * - 기본값 -> scheduled (시공 예정 지역)
 */
export function mapKakaoEventToScheduleItem(
  event: KakaoCalendarEventRaw
): WorkScheduleItem | null {
  if (!event.start_at) return null;
  const parsedDate = new Date(event.start_at);
  if (Number.isNaN(parsedDate.getTime())) return null;

  const date = getKoreaTodayKey(parsedDate);
  const title = event.title || '';

  let status: ActiveScheduleStatus = 'scheduled';
  if (/\[?\s*마감\s*\]?/.test(title)) {
    status = 'closed';
  } else if (/\[?\s*조율\s*\]?/.test(title)) {
    status = 'coordinating';
  } else if (/\[?\s*가능\s*\]?/.test(title)) {
    status = 'available';
  }

  const regionSource = event.location || title;
  const region = extractSiGunGu(regionSource);

  return {
    id: `kakao-${event.id}`,
    date,
    status,
    region,
    source: 'kakao_calendar',
    externalEventId: event.id,
  };
}
