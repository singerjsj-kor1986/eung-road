import {
  KakaoCalendarEventRaw,
  ScheduleDataProvider,
  ScheduleFeedResult,
  WorkScheduleItem,
} from './types';
import { mapKakaoEventToScheduleItem } from './utils';

/**
 * 실제 카카오톡 캘린더 API 연동 전 사용하는 기본 Provider.
 * 가상 일정을 실제 일정처럼 내려주지 않으며, UI에서 모든 예정 날짜를
 * '일정 확인 필요' 상태로 표시하도록 빈 목록과 isConnected: false를 반환합니다.
 */
export const unlinkedScheduleProvider: ScheduleDataProvider = {
  source: 'none',

  async getMonthlySchedules(): Promise<ScheduleFeedResult> {
    return {
      isConnected: false,
      source: 'none',
      lastSyncedAt: null,
      items: [],
    };
  },

  async getUpcomingSchedules(): Promise<ScheduleFeedResult> {
    return {
      isConnected: false,
      source: 'none',
      lastSyncedAt: null,
      items: [],
    };
  },
};

/**
 * 향후 카카오톡 캘린더 API 연동용 Provider (백엔드 Route Handler `/api/schedule` 연결 시 사용).
 * NEXT_PUBLIC_SCHEDULE_API_ENABLED=true 설정 후 `/api/schedule` 엔드포인트를 구현하면
 * UI 수정 없이 즉시 실시간 시공 일정이 반영됩니다.
 */
export const kakaoCalendarScheduleProvider: ScheduleDataProvider = {
  source: 'kakao_calendar',

  async getMonthlySchedules(year: number, month: number): Promise<ScheduleFeedResult> {
    const res = await fetch(`/api/schedule?year=${year}&month=${month}`, {
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`시공 일정 API 응답 오류 (${res.status})`);
    }

    const data: {
      isConnected?: boolean;
      lastSyncedAt?: string | null;
      items?: WorkScheduleItem[];
      rawEvents?: KakaoCalendarEventRaw[];
    } = await res.json();

    const normalizedItems: WorkScheduleItem[] =
      data.items ??
      (data.rawEvents ?? [])
        .map(mapKakaoEventToScheduleItem)
        .filter((item): item is WorkScheduleItem => item !== null);

    return {
      isConnected: data.isConnected ?? true,
      source: 'kakao_calendar',
      lastSyncedAt: data.lastSyncedAt ?? new Date().toISOString(),
      items: normalizedItems,
    };
  },

  async getUpcomingSchedules(
    fromDateKey: string,
    limit: number = 5
  ): Promise<ScheduleFeedResult> {
    const res = await fetch(
      `/api/schedule?from=${encodeURIComponent(fromDateKey)}&limit=${limit}`,
      { cache: 'no-store' }
    );

    if (!res.ok) {
      throw new Error(`다가오는 시공 일정 API 응답 오류 (${res.status})`);
    }

    const data: {
      isConnected?: boolean;
      lastSyncedAt?: string | null;
      items?: WorkScheduleItem[];
      rawEvents?: KakaoCalendarEventRaw[];
    } = await res.json();

    const normalizedItems: WorkScheduleItem[] =
      data.items ??
      (data.rawEvents ?? [])
        .map(mapKakaoEventToScheduleItem)
        .filter((item): item is WorkScheduleItem => item !== null);

    return {
      isConnected: data.isConnected ?? true,
      source: 'kakao_calendar',
      lastSyncedAt: data.lastSyncedAt ?? new Date().toISOString(),
      items: normalizedItems.slice(0, limit),
    };
  },
};

/**
 * 현재 환경에 맞는 시공 일정 데이터 Provider를 반환합니다.
 * 현재는 실제 API 연동 전이므로 unlinkedScheduleProvider를 반환합니다.
 */
export function getScheduleProvider(): ScheduleDataProvider {
  if (process.env.NEXT_PUBLIC_SCHEDULE_API_ENABLED === 'true') {
    return kakaoCalendarScheduleProvider;
  }
  return unlinkedScheduleProvider;
}
