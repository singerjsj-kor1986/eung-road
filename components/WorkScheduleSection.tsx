'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActiveScheduleStatus,
  LEGEND_STATUS_ORDER,
  SCHEDULE_STATUS_META,
  ScheduleDisplayStatus,
  ScheduleFeedResult,
  WorkScheduleItem,
} from '@/lib/schedule/types';
import {
  buildMonthCalendarCells,
  extractSiGunGu,
  formatKoreanDate,
  getKoreaTodayKey,
  parseDateKey,
  resolveDaySchedule,
  compactRegionLabel,
  publicRegionRows,
  uniquePublicRegions,
} from '@/lib/schedule/utils';
import { DailyWeather, DEFAULT_WEATHER_REGION, PublicWeatherResponse } from '@/lib/weather/types';
import { formatKst, formatTemps, TemperatureRange, WeatherIcon } from '@/components/weather/WeatherIcon';

const KAKAO_CHAT_URL = 'https://open.kakao.com/o/sv4661ui';
const PHONE_NUMBER = '010-8339-6557';
const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const PUBLIC_STATUSES = new Set<ActiveScheduleStatus>(['available', 'scheduled', 'coordinating', 'closed']);

const HOME_STATUS_SURFACE: Record<ScheduleDisplayStatus, { badgeClass: string; cellAccentClass: string; cellTextClass: string }> = {
  available: {
    badgeClass: 'bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0]',
    cellAccentClass: 'border-[#BBF7D0] bg-[#F0FDF4] hover:border-[#15803D]',
    cellTextClass: 'text-[#15803D]',
  },
  scheduled: {
    badgeClass: 'bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE]',
    cellAccentClass: 'border-[#BFDBFE] bg-[#EFF6FF] hover:border-[#1D4ED8]',
    cellTextClass: 'text-[#1D4ED8]',
  },
  coordinating: {
    badgeClass: 'bg-[#FEF9C3] text-[#A16207] border border-[#FDE68A]',
    cellAccentClass: 'border-[#FDE68A] bg-[#FEFCE8] hover:border-[#CA8A04]',
    cellTextClass: 'text-[#A16207]',
  },
  closed: {
    badgeClass: 'bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]',
    cellAccentClass: 'border-[#FECACA] bg-[#FEF2F2] hover:border-[#DC2626]',
    cellTextClass: 'text-[#B91C1C]',
  },
  past: {
    badgeClass: 'bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0]',
    cellAccentClass: 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1]',
    cellTextClass: 'text-[#64748B]',
  },
  unconfirmed: {
    badgeClass: 'bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0]',
    cellAccentClass: 'border-[#E2E8F0] bg-white hover:border-[#15803D]',
    cellTextClass: 'text-[#64748B]',
  },
};

const emptyFeed: ScheduleFeedResult = {
  isConnected: false,
  source: 'none',
  lastSyncedAt: null,
  items: [],
};

function toPublicCalendarItem(raw: unknown): WorkScheduleItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const date = String(row.date ?? '').slice(0, 10);
  const region = extractSiGunGu(typeof row.region === 'string' ? row.region : '');
  const status = String(row.status ?? '') as ActiveScheduleStatus;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !region || !PUBLIC_STATUSES.has(status)) return null;
  return {
    id: String(row.id ?? `${date}-${region}`),
    date,
    region,
    status,
    source: 'manual',
  };
}

export default function WorkScheduleSection() {
  const todayKey = useMemo(() => getKoreaTodayKey(), []);
  const initialToday = useMemo(() => parseDateKey(todayKey), [todayKey]);

  const [viewYear, setViewYear] = useState<number>(initialToday.year);
  const [viewMonth, setViewMonth] = useState<number>(initialToday.month);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  const [monthlyFeed, setMonthlyFeed] = useState<ScheduleFeedResult>(emptyFeed);
  const [privateDates, setPrivateDates] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weather, setWeather] = useState<PublicWeatherResponse | null>(null);

  useEffect(() => {
    let isCancelled = false;

    const loadPublicSchedules = async () => {
      setIsLoading(true);
      try {
        const response = await fetch('/api/public/schedule', { cache: 'no-store' });
        const data = await response.json().catch(() => null);
        if (isCancelled) return;

        if (!response.ok || !data?.connected) {
          setLoadError('일정 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.');
          setMonthlyFeed(emptyFeed);
          setPrivateDates([]);
          return;
        }

        const rawItems: unknown[] = Array.isArray(data.items) ? data.items : [];
        const items: WorkScheduleItem[] = rawItems
          .map(toPublicCalendarItem)
          .filter((item): item is WorkScheduleItem => item !== null);
        const feed: ScheduleFeedResult = {
          isConnected: true,
          source: 'field',
          lastSyncedAt: new Date().toISOString(),
          items,
        };
        const hiddenDates = Array.isArray(data.privateDates)
          ? data.privateDates.filter((date: unknown): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
          : [];
        setLoadError(null);
        setPrivateDates(hiddenDates);
        setMonthlyFeed(feed);
      } catch {
        if (!isCancelled) {
          setLoadError('일정 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.');
          setMonthlyFeed(emptyFeed);
          setPrivateDates([]);
        }
      } finally {
        if (!isCancelled) setIsLoading(false);
      }
    };

    void loadPublicSchedules();
    const timer = window.setInterval(() => void loadPublicSchedules(), 20000);
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') void loadPublicSchedules();
    };
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      isCancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [todayKey]);

  const itemsByDate = useMemo(() => {
    const map: Record<string, WorkScheduleItem> = {};
    for (const item of monthlyFeed.items) {
      if (!map[item.date]) map[item.date] = item;
    }
    return map;
  }, [monthlyFeed.items]);

  const calendarCells = useMemo(
    () => buildMonthCalendarCells(viewYear, viewMonth, todayKey),
    [viewYear, viewMonth, todayKey]
  );

  const weatherRegionKey = useMemo(() => {
    if (!monthlyFeed.isConnected) return '';
    const regions = new Set<string>([DEFAULT_WEATHER_REGION]);
    for (const item of monthlyFeed.items) {
      const region = extractSiGunGu(item.region);
      if (region) regions.add(region);
    }
    return [...regions].sort().join(',');
  }, [monthlyFeed.isConnected, monthlyFeed.items]);

  const weatherRange = calendarCells.length
    ? `${calendarCells[0].dateKey},${calendarCells[calendarCells.length - 1].dateKey}`
    : '';

  useEffect(() => {
    if (!weatherRegionKey || !weatherRange) return;
    let cancelled = false;
    const [from, to] = weatherRange.split(',');
    const params = new URLSearchParams({ from, to, regions: weatherRegionKey });
    fetch(`/api/public/weather?${params.toString()}`, { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: PublicWeatherResponse) => {
        if (!cancelled) setWeather(data);
      })
      .catch(() => {
        if (!cancelled) {
          setWeather({
            available: false,
            reason: '기상청 예보를 불러오지 못했습니다.',
            source: '기상청 단기예보·중기예보',
            fetchedAt: null,
            days: [],
            unmatched: [],
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [weatherRegionKey, weatherRange]);

  const weatherByKey = useMemo(() => {
    const map = new Map<string, DailyWeather>();
    for (const day of weather?.days ?? []) map.set(`${day.date}|${day.requested}`, day);
    return map;
  }, [weather]);

  const scheduleRegionsForDate = (dateKey: string): string[] => {
    if (!monthlyFeed.isConnected) return [];
    return uniquePublicRegions(monthlyFeed.items.filter((item) => item.date === dateKey));
  };

  const regionsForDate = (dateKey: string): string[] => {
    if (dateKey < todayKey) return [];
    const regions = scheduleRegionsForDate(dateKey);
    return regions.length > 0 ? regions : [DEFAULT_WEATHER_REGION];
  };

  const selectedWeatherRegions = scheduleRegionsForDate(selectedDateKey).length > 0
    ? scheduleRegionsForDate(selectedDateKey)
    : selectedDateKey >= todayKey
      ? [DEFAULT_WEATHER_REGION]
      : [];

  const privateDateSet = useMemo(() => new Set(privateDates), [privateDates]);
  const scheduleReady = monthlyFeed.isConnected && !loadError;

  const selectedResolved = useMemo(
    () =>
      resolveDaySchedule(
        selectedDateKey,
        todayKey,
        itemsByDate,
        scheduleReady,
        privateDateSet
      ),
    [selectedDateKey, todayKey, itemsByDate, scheduleReady, privateDateSet]
  );

  const selectedMeta = SCHEDULE_STATUS_META[selectedResolved.status];
  const selectedDayItems = monthlyFeed.isConnected
    ? monthlyFeed.items.filter((item) => item.date === selectedDateKey)
    : [];

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((prev) => prev - 1);
      setViewMonth(12);
    } else {
      setViewMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((prev) => prev + 1);
      setViewMonth(1);
    } else {
      setViewMonth((prev) => prev + 1);
    }
  };

  const handleGoToday = () => {
    const { year, month } = parseDateKey(todayKey);
    setViewYear(year);
    setViewMonth(month);
    setSelectedDateKey(todayKey);
  };

  const handleSelectDate = (dateKey: string, cellYear: number, cellMonth: number) => {
    setSelectedDateKey(dateKey);
    if (cellYear !== viewYear || cellMonth !== viewMonth) {
      setViewYear(cellYear);
      setViewMonth(cellMonth);
    }
  };

  const isViewingCurrentMonth =
    viewYear === initialToday.year && viewMonth === initialToday.month;

  const selectedRegionRows = publicRegionRows(selectedDayItems);

  const selectedRegionDisplay = (() => {
    if (selectedRegionRows.length > 1) {
      return `${selectedRegionRows[0].region} 외 ${selectedRegionRows.length - 1}개 지역`;
    }
    if (selectedRegionRows.length === 1) return selectedRegionRows[0].region;
    if (selectedResolved.displayRegion) {
      return selectedResolved.displayRegion;
    }
    if (selectedResolved.status === 'past') {
      return '종료된 일정';
    }
    if (!scheduleReady) {
      return '일정 확인 필요';
    }
    if (selectedResolved.status === 'available') {
      return '전 지역 시공 문의 가능';
    }
    if (selectedResolved.status === 'coordinating') {
      return '공개된 시공 지역 없음';
    }
    return '일정 확인 필요';
  })();

  return (
    <section
      id="schedule"
      className="relative scroll-mt-16 md:scroll-mt-20 lg:scroll-mt-[4.75rem] py-16 md:py-24 lg:pt-[4.75rem] lg:pb-20 px-4 md:px-12 bg-[#F4F6F8] overflow-hidden"
    >
      <div className="max-w-7xl mx-auto relative z-10">
        {/* 섹션 헤더 */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 md:mb-12">
          <div>
            <div className="inline-flex items-center gap-3 mb-2">
              <span className="w-8 h-[1px] bg-[#15803D]" />
              <span className="text-[#15803D] text-[10px] font-black tracking-[0.5em] uppercase">
                WORK SCHEDULE
              </span>
            </div>
            <h2 className="text-2xl md:text-4xl font-black text-[#172B42] tracking-tight">
              실시간 시공 일정
            </h2>
            <p className="text-[#64748B] text-xs sm:text-sm md:text-base mt-2 break-keep leading-relaxed">
              월별 시공 일정을 확인하고 원하시는 날짜의 시공 가능 여부를 문의하실 수 있습니다.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto px-3.5 py-2 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-bold text-[#64748B]">
            <span
              className={`w-2 h-2 rounded-full ${
                monthlyFeed.isConnected ? 'bg-[#15803D]' : 'bg-slate-400'
              }`}
            />
            <span>
              {loadError
                ? '일정 정보를 불러오지 못했습니다'
                : monthlyFeed.isConnected
                ? '공개 일정 반영 중'
                : '일정 확인 필요'}
            </span>
          </div>
        </div>

        {loadError && (
          <p className="mb-6 rounded-2xl border border-[#FDE68A] bg-[#FEFCE8] px-4 py-3 text-sm leading-relaxed text-[#A16207]">
            {loadError}
          </p>
        )}

        {/* 모바일: 달력 아래 선택일 상세. PC: 넓은 달력과 우측 선택일 상세 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* 좌측: 월별 달력 카드 */}
          <div className="lg:col-span-8 xl:col-span-9 bg-white border border-[#E2E8F0] rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm">
            {/* 달력 상단 컨트롤 */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <h3 className="text-xl sm:text-2xl font-black text-[#172B42] tracking-tight">
                  {viewYear}년 {viewMonth}월
                </h3>
                {isLoading && (
                  <span className="text-[11px] text-[#15803D] font-bold">
                    불러오는 중...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={handleGoToday}
                  className={`px-3 sm:px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                    isViewingCurrentMonth && selectedDateKey === todayKey
                      ? 'bg-[#F0FDF4] border-[#15803D] text-[#15803D]'
                      : 'bg-white border-[#E2E8F0] text-[#172B42] hover:border-[#15803D] hover:text-[#15803D]'
                  }`}
                >
                  오늘
                </button>
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="이전 달"
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#15803D] text-[#172B42] text-xs font-bold transition-all cursor-pointer"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                  <span className="hidden sm:inline">이전 달</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="다음 달"
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#15803D] text-[#172B42] text-xs font-bold transition-all cursor-pointer"
                >
                  <span className="hidden sm:inline">다음 달</span>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </div>
            </div>

            <p className="mb-4 text-[11px] leading-relaxed text-[#64748B] sm:text-xs">
              <span className="font-bold text-[#172B42]">기본 날씨 기준: {DEFAULT_WEATHER_REGION}</span>
              <span className="mt-0.5 block">시공 일정이 있는 날짜는 해당 시공 지역의 기상예보를 사용합니다.</span>
            </p>

            {/* 상태 색상 범례 */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] mb-5">
              {LEGEND_STATUS_ORDER.map((statusKey) => {
                const meta = SCHEDULE_STATUS_META[statusKey];
                return (
                  <div
                    key={statusKey}
                    className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-[#64748B]"
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${meta.dotClass}`} />
                    <span>{meta.label}</span>
                  </div>
                );
              })}
            </div>

            {weather?.reason && (
              <p className="mb-4 text-[11px] sm:text-xs leading-relaxed text-[#64748B]">
                {weather.reason} 시공 일정은 날씨와 별도로 표시됩니다.
              </p>
            )}

            {/* 요일 헤더 */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2 text-center">
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className={`py-1.5 text-[11px] sm:text-xs font-black tracking-wider ${
                    idx === 0
                      ? 'text-[#DC2626]'
                      : idx === 6
                      ? 'text-[#2563EB]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* 월별 날짜 셀 */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {calendarCells.map((cell) => {
                const resolved = resolveDaySchedule(
                  cell.dateKey,
                  todayKey,
                  itemsByDate,
                  scheduleReady,
                  privateDateSet
                );
                const meta = SCHEDULE_STATUS_META[resolved.status];
                const surface = HOME_STATUS_SURFACE[resolved.status];
                const isSelected = cell.dateKey === selectedDateKey;
                const dayRegions = uniquePublicRegions(monthlyFeed.items.filter((item) => item.date === cell.dateKey));
                const regionLabel = compactRegionLabel(dayRegions);
                const cellRegions = regionsForDate(cell.dateKey);
                const cellWeather = cellRegions.length > 0 ? weatherByKey.get(`${cell.dateKey}|${cellRegions[0]}`) : undefined;
                const extraRegionCount = Math.max(0, cellRegions.length - 1);
                const cellTemp = cellWeather ? formatTemps(cellWeather.tmin, cellWeather.tmax) : null;

                const dayNumberColor = !cell.isCurrentMonth
                  ? 'text-[#94A3B8]'
                  : resolved.status === 'past'
                  ? 'text-[#94A3B8]'
                  : cell.dayOfWeek === 0
                  ? 'text-[#DC2626]'
                  : cell.dayOfWeek === 6
                  ? 'text-[#2563EB]'
                  : 'text-[#172B42]';

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectDate(cell.dateKey, cell.year, cell.month)}
                    aria-label={`${formatKoreanDate(cell.dateKey)} - ${meta.label}${cellWeather?.region ? ` - ${cellWeather.region}` : ''}${cellWeather?.label ? ` ${cellWeather.label}` : ''}${cellTemp ? ` ${cellTemp}` : ''}${extraRegionCount > 0 ? ` - 외 ${extraRegionCount}개 지역 날씨는 선택 후 확인` : ''}`}
                    aria-pressed={isSelected}
                    className={`group relative flex flex-col justify-between p-1.5 sm:p-2.5 min-h-[72px] sm:min-h-[96px] md:min-h-[104px] rounded-xl sm:rounded-2xl border text-left transition-all cursor-pointer ${
                      surface.cellAccentClass
                    } ${!cell.isCurrentMonth ? 'opacity-55 hover:opacity-100' : ''} ${
                      isSelected
                        ? 'ring-2 ring-[#15803D] border-[#15803D] bg-white'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between w-full gap-1">
                      <span
                        className={`text-xs sm:text-sm font-extrabold leading-none ${
                          cell.isToday ? 'text-[#15803D]' : dayNumberColor
                        }`}
                      >
                        {cell.day}
                      </span>
                      {cell.isToday ? (
                        <>
                          <span className="sm:hidden w-2 h-2 rounded-full bg-[#15803D] flex-shrink-0" />
                          <span className="hidden sm:inline-block whitespace-nowrap px-1.5 py-0.5 rounded-full bg-[#15803D] text-white text-[9px] font-black leading-none">
                            오늘
                          </span>
                        </>
                      ) : (
                        <span
                          className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full flex-shrink-0 ${meta.dotClass}`}
                        />
                      )}
                    </div>

                    {cellWeather && (cellWeather.icon || cellTemp) && (
                      <div className="mt-1 min-w-0">
                        <div className="flex items-center gap-0.5 sm:hidden">
                          <WeatherIcon kind={cellWeather.icon} tone="light" className="h-4 w-4 shrink-0" />
                          <span className="flex min-w-0 flex-col leading-none">
                            {cellWeather.tmax !== null && (
                              <span className="text-[10px] font-bold text-[#DC2626]">{cellWeather.tmax}°</span>
                            )}
                            {cellWeather.tmin !== null && (
                              <span className="text-[10px] font-bold text-[#0284C7]">{cellWeather.tmin}°</span>
                            )}
                          </span>
                        </div>
                        <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                          <div className="flex items-center gap-1">
                            <WeatherIcon kind={cellWeather.icon} tone="light" className="h-[18px] w-[18px] shrink-0" />
                            <TemperatureRange tmin={cellWeather.tmin} tmax={cellWeather.tmax} tone="light" className="text-[11px]" />
                          </div>
                          {cellWeather.pop !== null && (
                            <span className="text-[10px] font-bold leading-none text-[#2563EB]">강수 {cellWeather.pop}%</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 상태 / 지역 텍스트 */}
                    <div className="mt-auto pt-1 w-full">
                      {regionLabel && resolved.status !== 'past' ? (
                        <span
                          className={`block truncate text-[9px] sm:text-[11px] font-bold leading-tight ${surface.cellTextClass}`}
                        >
                          {regionLabel}
                        </span>
                      ) : (
                        <>
                          {/* 모바일: 좁은 폭에서도 말줄임 없이 깔끔하게 표기 */}
                          <span
                            className={`block sm:hidden text-[8.5px] font-semibold leading-[1.2] break-keep ${surface.cellTextClass}`}
                          >
                            {resolved.status === 'unconfirmed'
                              ? '확인 필요'
                              : resolved.status === 'past'
                              ? '지난 날짜'
                              : meta.shortLabel}
                          </span>
                          {/* PC/태블릿: 전체 상태 라벨 표시 */}
                          <span
                            className={`hidden sm:block truncate text-[10px] md:text-[11px] font-semibold leading-tight ${surface.cellTextClass}`}
                          >
                            {meta.label}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {weather?.available && (
              <p className="mt-4 text-[11px] leading-relaxed text-[#64748B] sm:text-xs">
                날씨 출처: {weather.source}
                {weather.fetchedAt ? ` · 조회 ${formatKst(weather.fetchedAt)}` : ''}
              </p>
            )}

            <div className="mt-4 pt-4 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#64748B]">
              <span>날짜를 클릭하면 해당 날짜의 시공 지역과 상태를 확인할 수 있습니다.</span>
              <span className="text-[#172B42] font-semibold">
                시공 지역은 시·군·구 단위로만 공개
              </span>
            </div>

            <div className="mt-5 pt-5 border-t border-[#E2E8F0]">
              <h3 className="text-base sm:text-lg font-black text-[#172B42] tracking-tight mb-3">
                시공 일정 및 견적 상담
              </h3>
              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                <a
                  href={KAKAO_CHAT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-3.5 px-2 bg-[#FAE100] text-[#3C1E1E] font-[900] text-[13px] sm:text-sm hover:bg-white transition-all rounded-xl shadow-md flex items-center justify-center gap-1.5 tracking-tight"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <path d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.85 5.31 4.63 6.72-.15.55-.96 3.51-1 3.74 0 0-.02.17.09.24.11.06.24.01.24.01.32-.04 3.7-2.42 4.28-2.83.57.08 1.16.12 1.76.12 5.52 0 10-3.58 10-8s-4.48-8-10-8z" />
                  </svg>
                  <span>카톡 상담</span>
                </a>
                <a
                  href={`tel:${PHONE_NUMBER}`}
                  className="py-3.5 px-2 border border-[#E2E8F0] bg-white text-[#172B42] font-[900] text-[13px] sm:text-sm hover:border-[#15803D] hover:text-[#15803D] transition-all rounded-xl flex items-center justify-center gap-1.5 tracking-tight"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.55 2.81.68A2 2 0 0 1 22 16.92z" />
                  </svg>
                  <span>전화 상담</span>
                </a>
              </div>
            </div>
          </div>

          {/* 선택 날짜 상세 */}
          <div className="lg:col-span-4 xl:col-span-3">
            {/* 선택 날짜 상세 패널 */}
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-[#15803D] text-[10px] font-black tracking-[0.35em] uppercase">
                  SELECTED DATE
                </span>
                {selectedDateKey === todayKey && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] text-[10px] font-black">
                    TODAY
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <h3 className="text-lg sm:text-xl font-black text-[#172B42] tracking-tight">
                  {formatKoreanDate(selectedDateKey)}
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${HOME_STATUS_SURFACE[selectedResolved.status].badgeClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${selectedMeta.dotClass}`} />
                  {selectedMeta.label}
                </span>
              </div>

              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 space-y-3 mb-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[#64748B] font-semibold shrink-0">진행 상태</span>
                  <span className="text-[#172B42] font-bold text-right">{selectedMeta.label}</span>
                </div>
                <div className="h-[1px] bg-[#E2E8F0]" />
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[#64748B] font-semibold shrink-0">시공 지역</span>
                  <span className="text-[#172B42] font-bold text-right break-keep">
                    {selectedRegionDisplay}
                  </span>
                </div>
                {selectedRegionRows.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {selectedRegionRows.map((item) => (
                      <li key={item.region} className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#172B42] font-bold">{item.region}</span>
                        <span className="text-[#64748B]">{SCHEDULE_STATUS_META[item.status].label}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] text-[#94A3B8] pt-1">
                  ※ 현장 보안 및 개인정보 보호를 위해 시·군·구 단위로만 공개됩니다.
                </p>
              </div>

              <SelectedDayWeather
                regions={selectedWeatherRegions}
                usesScheduleRegion={uniquePublicRegions(selectedDayItems).length > 0}
                weatherByKey={weatherByKey}
                dateKey={selectedDateKey}
                expired={selectedDateKey < todayKey}
                pending={weather === null && !loadError}
                unmatched={weather?.unmatched ?? []}
              />

              <p className="text-xs sm:text-[13px] text-[#64748B] leading-relaxed break-keep">
                {selectedMeta.description}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function forecastBasis(requested: string, resolved?: string | null): string {
  if (requested === DEFAULT_WEATHER_REGION) return DEFAULT_WEATHER_REGION;
  return resolved?.trim() || requested;
}

function SelectedDayWeather({
  regions,
  usesScheduleRegion,
  weatherByKey,
  dateKey,
  expired,
  pending,
  unmatched,
}: {
  regions: string[];
  usesScheduleRegion: boolean;
  weatherByKey: Map<string, DailyWeather>;
  dateKey: string;
  expired: boolean;
  pending: boolean;
  unmatched: string[];
}) {
  if (regions.length === 0) return null;
  const rows = regions.map((region) => ({ region, day: weatherByKey.get(`${dateKey}|${region}`) }));
  const hasForecast = rows.some((row) => row.day);

  return (
    <div className="mb-4 space-y-2">
      <p className="text-[11px] leading-relaxed text-[#64748B]">
        {usesScheduleRegion
          ? expired && !hasForecast
            ? '이 날짜의 공개 시공 지역입니다. 지난 날짜의 기상예보 수치는 표시하지 않습니다.'
            : '이 날짜는 공개된 시공 지역의 기상예보입니다.'
          : '이 날짜에 공개된 시공 일정이 없어 기본 지역 예보를 표시합니다.'}
      </p>
      {rows.map(({ region, day }) => {
        const basis = forecastBasis(region, day?.region);
        return (
        <div key={region} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <p className="text-[11px] font-bold text-[#172B42]">날씨 기준: {basis}</p>
          {day ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#172B42]">
              <span className="inline-flex items-center gap-1.5 font-bold">
                <WeatherIcon kind={day.icon} tone="light" className="h-5 w-5" />
                {day.label}
              </span>
              <TemperatureRange tmin={day.tmin} tmax={day.tmax} tone="light" className="text-sm" />
              {day.pop !== null && <span className="font-bold text-[#2563EB]">강수 {day.pop}%</span>}
            </div>
          ) : unmatched.includes(region) ? (
            <p className="mt-1 text-xs text-[#64748B]">이 지역의 예보 지점을 찾지 못했습니다.</p>
          ) : pending || expired ? null : (
            <p className="mt-1 text-xs text-[#64748B]">이 날짜의 예보 데이터가 없습니다.</p>
          )}
          {day && (
            <p className="mt-1 text-[11px] leading-relaxed text-[#94A3B8]">
              {day.source}
              {day.tempZone ? ` · 중기기온 구역 ${day.tempZone}` : ''}
              {` · 발표 ${formatKst(day.issuedAt)}`}
            </p>
          )}
        </div>
        );
      })}
    </div>
  );
}
