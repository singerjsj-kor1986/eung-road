export type ActiveScheduleStatus =
  | 'available'    // 시공 가능 (녹색)
  | 'scheduled'    // 시공 예정 지역 (파란색)
  | 'coordinating' // 일정 조율 중 (노란색)
  | 'closed';      // 시공 마감 (빨간색)

export type ScheduleDisplayStatus =
  | ActiveScheduleStatus
  | 'past'         // 지난 날짜 (회색)
  | 'unconfirmed'; // 실제 일정 연동 전 기본 표시 ('일정 확인 필요')

export interface WorkScheduleItem {
  id: string;
  /** YYYY-MM-DD (Asia/Seoul 기준) */
  date: string;
  status: ActiveScheduleStatus;
  /** 원본 지역 문자열 — UI 노출 전 반드시 시·군·구 단위로 정제 */
  region?: string | null;
  /** 공종 요약 등 선택 정보 (향후 확장용) */
  workType?: string;
  /** 데이터 출처 */
  source: 'kakao_calendar' | 'manual';
  /** 외부 캘린더 원본 이벤트 ID (향후 동기화용) */
  externalEventId?: string;
}

/**
 * 향후 카카오톡 캘린더 API 연동 시 수신할 원본 이벤트 형태 (어댑터 입력 규격)
 */
export interface KakaoCalendarEventRaw {
  id: string;
  title: string;
  start_at: string;
  end_at?: string;
  location?: string;
  description?: string;
  color?: string;
}

export interface ScheduleFeedResult {
  /** 실제 외부 캘린더(카카오톡 캘린더 API 등)와 연동되었는지 여부 */
  isConnected: boolean;
  source: 'none' | 'kakao_calendar' | 'field';
  lastSyncedAt: string | null;
  items: WorkScheduleItem[];
}

export interface ScheduleDataProvider {
  readonly source: 'none' | 'kakao_calendar';
  getMonthlySchedules(year: number, month: number): Promise<ScheduleFeedResult>;
  getUpcomingSchedules(fromDateKey: string, limit?: number): Promise<ScheduleFeedResult>;
}

export interface ScheduleStatusMeta {
  key: ScheduleDisplayStatus;
  label: string;
  shortLabel: string;
  description: string;
  /** 범례 점 / 인디케이터 색상 */
  dotClass: string;
  /** 배지 배경·테두리·텍스트 스타일 */
  badgeClass: string;
  /** 달력 셀 강조 테두리/배경 */
  cellAccentClass: string;
  /** 달력 셀 내부 상태 텍스트 색상 */
  cellTextClass: string;
  /** 범례 노출 여부 */
  showInLegend: boolean;
}

export const SCHEDULE_STATUS_META: Record<ScheduleDisplayStatus, ScheduleStatusMeta> = {
  available: {
    key: 'available',
    label: '시공 가능',
    shortLabel: '시공 가능',
    description: '현재 해당 날짜에 신규 시공 예약 및 현장 투입이 가능합니다.',
    dotClass: 'bg-[#22C55E]',
    badgeClass: 'bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/35',
    cellAccentClass: 'border-[#22C55E]/30 bg-[#22C55E]/[0.07] hover:border-[#22C55E]/70',
    cellTextClass: 'text-[#4ADE80]',
    showInLegend: true,
  },
  scheduled: {
    key: 'scheduled',
    label: '시공 예정 지역',
    shortLabel: '시공 예정',
    description: '해당 권역 인근 시공이 예정되어 있어 동선 연계 및 일정 문의가 가능합니다.',
    dotClass: 'bg-[#3B82F6]',
    badgeClass: 'bg-[#3B82F6]/15 text-[#60A5FA] border border-[#3B82F6]/35',
    cellAccentClass: 'border-[#3B82F6]/30 bg-[#3B82F6]/[0.08] hover:border-[#3B82F6]/70',
    cellTextClass: 'text-[#60A5FA]',
    showInLegend: true,
  },
  coordinating: {
    key: 'coordinating',
    label: '일정 조율 중',
    shortLabel: '조율 중',
    description: '현장 여건 및 기상 상황에 따라 시공 일정을 조율하고 있습니다.',
    dotClass: 'bg-[#FACC15]',
    badgeClass: 'bg-[#FACC15]/15 text-[#FDE047] border border-[#FACC15]/35',
    cellAccentClass: 'border-[#FACC15]/30 bg-[#FACC15]/[0.07] hover:border-[#FACC15]/70',
    cellTextClass: 'text-[#FDE047]',
    showInLegend: true,
  },
  closed: {
    key: 'closed',
    label: '시공 마감',
    shortLabel: '시공 마감',
    description: '해당 날짜는 시공 일정이 마감되었습니다. 다른 날짜로 상담해 주세요.',
    dotClass: 'bg-[#EF4444]',
    badgeClass: 'bg-[#EF4444]/15 text-[#F87171] border border-[#EF4444]/35',
    cellAccentClass: 'border-[#EF4444]/30 bg-[#EF4444]/[0.08] hover:border-[#EF4444]/70',
    cellTextClass: 'text-[#F87171]',
    showInLegend: true,
  },
  past: {
    key: 'past',
    label: '지난 날짜',
    shortLabel: '지난 날짜',
    description: '이미 지난 날짜입니다. 오늘 이후 날짜를 선택하여 시공 일정을 확인해 주세요.',
    dotClass: 'bg-slate-500',
    badgeClass: 'bg-slate-500/15 text-slate-400 border border-slate-500/30',
    cellAccentClass: 'border-white/5 bg-slate-900/40 hover:border-slate-600/50',
    cellTextClass: 'text-slate-500',
    showInLegend: true,
  },
  unconfirmed: {
    key: 'unconfirmed',
    label: '일정 확인 필요',
    shortLabel: '일정 확인 필요',
    description: '실시간 캘린더 연동 전입니다. 정확한 시공 가능 여부와 지역 일정은 카카오톡 상담으로 확인해 주세요.',
    dotClass: 'bg-slate-400/70',
    badgeClass: 'bg-white/5 text-slate-200 border border-white/15',
    cellAccentClass: 'border-white/10 bg-[#0F172A]/75 hover:border-[#22C55E]/45',
    cellTextClass: 'text-slate-300/75',
    showInLegend: false,
  },
};

export const LEGEND_STATUS_ORDER: ScheduleDisplayStatus[] = [
  'available',
  'scheduled',
  'coordinating',
  'closed',
  'past',
];
