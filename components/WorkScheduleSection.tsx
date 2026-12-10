'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActiveScheduleStatus,
  LEGEND_STATUS_ORDER,
  SCHEDULE_STATUS_META,
  ScheduleFeedResult,
  WorkScheduleItem,
} from '@/lib/schedule/types';
import {
  buildMonthCalendarCells,
  extractSiGunGu,
  formatKoreanDate,
  formatShortKoreanDate,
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
        setLoadError(null);
        setMonthlyFeed(feed);
      } catch {
        if (!isCancelled) {
          setLoadError('일정 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.');
          setMonthlyFeed(emptyFeed);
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

  const regionsForDate = (dateKey: string): string[] => {
    if (!monthlyFeed.isConnected || dateKey < todayKey) return [];
    const regions = [...new Set(
      monthlyFeed.items
        .filter((item) => item.date === dateKey)
        .map((item) => extractSiGunGu(item.region))
        .filter((region): region is string => Boolean(region))
    )];
    return regions.length > 0 ? regions : [DEFAULT_WEATHER_REGION];
  };

  const selectedResolved = useMemo(
    () =>
      resolveDaySchedule(
        selectedDateKey,
        todayKey,
        itemsByDate,
        monthlyFeed.isConnected
      ),
    [selectedDateKey, todayKey, itemsByDate, monthlyFeed.isConnected]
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
  const upcomingDates = [...new Set(monthlyFeed.items.filter((item) => item.date >= todayKey).map((item) => item.date))].sort().slice(0, 5);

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
    if (!monthlyFeed.isConnected) {
      return '일정 확인 필요';
    }
    if (selectedResolved.status === 'available') {
      return '전 지역 시공 문의 가능';
    }
    return '일정 확인 필요';
  })();

  return (
    <section
      id="schedule"
      className="relative scroll-mt-16 md:scroll-mt-20 lg:scroll-mt-[4.75rem] py-16 md:py-24 lg:pt-[4.75rem] lg:pb-20 px-4 md:px-12 bg-[#0F172A] border-t border-white/5 lg:border-t-0 overflow-hidden"
    >
      {/* 은은한 배경 포인트 (기존 네이비·그린 톤 유지) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-0 w-72 h-72 md:w-96 md:h-96 bg-[#22C55E]/[0.04] rounded-full blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 -left-24 w-72 h-72 bg-[#22C55E]/[0.03] rounded-full blur-3xl"
      />

      <div className="max-w-7xl mx-auto relative z-10">
        {/* 섹션 헤더 */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8 md:mb-12">
          <div>
            <div className="inline-flex items-center gap-3 mb-2">
              <span className="w-8 h-[1px] bg-[#22C55E]" />
              <span className="text-[#22C55E] text-[10px] font-black tracking-[0.5em] uppercase">
                WORK SCHEDULE
              </span>
            </div>
            <h2 className="text-2xl md:text-4xl font-black text-white tracking-tight">
              실시간 시공 일정
            </h2>
            <p className="text-white/50 text-xs sm:text-sm md:text-base mt-2 break-keep leading-relaxed">
              월별 시공 일정을 확인하고 원하시는 날짜의 시공 가능 여부를 문의하실 수 있습니다.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto px-3.5 py-2 rounded-full bg-[#020617]/70 border border-white/10 text-[11px] font-bold text-slate-300">
            <span
              className={`w-2 h-2 rounded-full ${
                monthlyFeed.isConnected ? 'bg-[#22C55E] animate-pulse' : 'bg-slate-400'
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
          <p className="mb-6 rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">
            {loadError}
          </p>
        )}

        {/* 메인 그리드: 좌측 월별 달력 / 우측 선택일 상세 + 다가오는 일정 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* 좌측: 월별 달력 카드 */}
          <div className="lg:col-span-7 xl:col-span-8 bg-[#020617]/75 border border-white/10 rounded-3xl p-4 sm:p-6 md:p-8 shadow-2xl">
            {/* 달력 상단 컨트롤 */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  {viewYear}년 {viewMonth}월
                </h3>
                {isLoading && (
                  <span className="text-[11px] text-[#22C55E] font-bold animate-pulse">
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
                      ? 'bg-[#22C55E]/20 border-[#22C55E]/50 text-[#4ADE80]'
                      : 'bg-white/5 border-white/10 text-white hover:border-[#22C55E] hover:text-[#4ADE80]'
                  }`}
                >
                  오늘
                </button>
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="이전 달"
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:border-[#22C55E]/60 hover:bg-white/10 text-white text-xs font-bold transition-all cursor-pointer"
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
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:border-[#22C55E]/60 hover:bg-white/10 text-white text-xs font-bold transition-all cursor-pointer"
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

            {/* 상태 색상 범례 */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-2xl bg-white/[0.03] border border-white/5 mb-5">
              {LEGEND_STATUS_ORDER.map((statusKey) => {
                const meta = SCHEDULE_STATUS_META[statusKey];
                return (
                  <div
                    key={statusKey}
                    className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-300"
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${meta.dotClass}`} />
                    <span>{meta.label}</span>
                  </div>
                );
              })}
            </div>

            {weather?.reason && (
              <p className="mb-4 text-[11px] sm:text-xs leading-relaxed text-white/45">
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
                      ? 'text-red-400/80'
                      : idx === 6
                      ? 'text-sky-400/80'
                      : 'text-white/45'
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
                  monthlyFeed.isConnected
                );
                const meta = SCHEDULE_STATUS_META[resolved.status];
                const isSelected = cell.dateKey === selectedDateKey;
                const dayRegions = uniquePublicRegions(monthlyFeed.items.filter((item) => item.date === cell.dateKey));
                const regionLabel = compactRegionLabel(dayRegions);
                const cellRegions = regionsForDate(cell.dateKey);
                const cellWeather = cellRegions.length > 0 ? weatherByKey.get(`${cell.dateKey}|${cellRegions[0]}`) : undefined;
                const cellTemp = cellWeather ? formatTemps(cellWeather.tmin, cellWeather.tmax) : null;

                const dayNumberColor = !cell.isCurrentMonth
                  ? 'text-white/25'
                  : resolved.status === 'past'
                  ? 'text-slate-500'
                  : cell.dayOfWeek === 0
                  ? 'text-red-300'
                  : cell.dayOfWeek === 6
                  ? 'text-sky-300'
                  : 'text-white';

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => handleSelectDate(cell.dateKey, cell.year, cell.month)}
                    aria-label={`${formatKoreanDate(cell.dateKey)} - ${meta.label}${cellWeather?.label ? ` - ${cellWeather.label}` : ''}${cellTemp ? ` ${cellTemp}` : ''}`}
                    aria-pressed={isSelected}
                    className={`group relative flex flex-col justify-between p-1.5 sm:p-2.5 min-h-[72px] sm:min-h-[96px] md:min-h-[104px] rounded-xl sm:rounded-2xl border text-left transition-all cursor-pointer ${
                      meta.cellAccentClass
                    } ${!cell.isCurrentMonth ? 'opacity-35 hover:opacity-70' : ''} ${
                      isSelected
                        ? 'ring-2 ring-[#22C55E] border-[#22C55E] bg-[#0F172A] shadow-[0_0_20px_rgba(34,197,94,0.18)]'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between w-full gap-1">
                      <span
                        className={`text-xs sm:text-sm font-extrabold leading-none ${
                          cell.isToday ? 'text-[#4ADE80]' : dayNumberColor
                        }`}
                      >
                        {cell.day}
                      </span>
                      {cell.isToday ? (
                        <>
                          <span className="sm:hidden w-2 h-2 rounded-full bg-[#22C55E] flex-shrink-0 shadow-[0_0_8px_rgba(34,197,94,0.8)]" />
                          <span className="hidden sm:inline-block whitespace-nowrap px-1.5 py-0.5 rounded-full bg-[#22C55E] text-[#020617] text-[9px] font-black leading-none">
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
                          <WeatherIcon kind={cellWeather.icon} className="h-4 w-4 shrink-0" />
                          <span className="flex min-w-0 flex-col leading-none">
                            {cellWeather.tmax !== null && (
                              <span className="text-[10px] font-bold text-[#FCA5A5]">{cellWeather.tmax}°</span>
                            )}
                            {cellWeather.tmin !== null && (
                              <span className="text-[10px] font-bold text-[#7DD3FC]">{cellWeather.tmin}°</span>
                            )}
                          </span>
                        </div>
                        <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                          <div className="flex items-center gap-1">
                            <WeatherIcon kind={cellWeather.icon} className="h-[18px] w-[18px] shrink-0" />
                            <TemperatureRange tmin={cellWeather.tmin} tmax={cellWeather.tmax} className="text-[11px]" />
                          </div>
                          {cellWeather.pop !== null && (
                            <span className="text-[10px] font-bold leading-none text-[#93C5FD]">강수 {cellWeather.pop}%</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 상태 / 지역 텍스트 */}
                    <div className="mt-auto pt-1 w-full">
                      {regionLabel && resolved.status !== 'past' ? (
                        <span
                          className={`block truncate text-[9px] sm:text-[11px] font-bold leading-tight ${meta.cellTextClass}`}
                        >
                          {regionLabel}
                        </span>
                      ) : (
                        <>
                          {/* 모바일: 좁은 폭에서도 말줄임 없이 깔끔하게 표기 */}
                          <span
                            className={`block sm:hidden text-[8.5px] font-semibold leading-[1.2] break-keep ${meta.cellTextClass}`}
                          >
                            {resolved.status === 'unconfirmed'
                              ? '확인 필요'
                              : resolved.status === 'past'
                              ? '지난 날짜'
                              : meta.shortLabel}
                          </span>
                          {/* PC/태블릿: 전체 상태 라벨 표시 */}
                          <span
                            className={`hidden sm:block truncate text-[10px] md:text-[11px] font-semibold leading-tight ${meta.cellTextClass}`}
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
              <p className="mt-4 text-[11px] leading-relaxed text-white/55 sm:text-xs">
                날씨 출처: {weather.source}
                {weather.fetchedAt ? ` · 조회 ${formatKst(weather.fetchedAt)}` : ''}
                {` · 기본 지역 ${DEFAULT_WEATHER_REGION}`}
              </p>
            )}

            <div className="mt-4 pt-4 border-t border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-white/40">
              <span>날짜를 클릭하면 해당 날짜의 시공 지역과 상태를 확인할 수 있습니다.</span>
              <span className="text-white/50 font-semibold">
                시공 지역은 시·군·구 단위로만 공개
              </span>
            </div>

            <div className="mt-5 pt-5 border-t border-white/5">
              <h3 className="text-base sm:text-lg font-black text-white tracking-tight mb-3">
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
                  className="py-3.5 px-2 border border-white/10 bg-white/5 text-white font-[900] text-[13px] sm:text-sm hover:bg-white hover:text-black transition-all rounded-xl flex items-center justify-center gap-1.5 tracking-tight"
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

          {/* 우측: 선택 날짜 상세 + 다가오는 시공 일정 목록 */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-6">
            {/* 선택 날짜 상세 패널 */}
            <div className="bg-[#020617]/75 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-[#22C55E] text-[10px] font-black tracking-[0.35em] uppercase">
                  SELECTED DATE
                </span>
                {selectedDateKey === todayKey && (
                  <span className="px-2 py-0.5 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#4ADE80] text-[10px] font-black">
                    TODAY
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <h3 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  {formatKoreanDate(selectedDateKey)}
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold ${selectedMeta.badgeClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${selectedMeta.dotClass}`} />
                  {selectedMeta.label}
                </span>
              </div>

              <div className="bg-white/[0.03] border border-white/5 rounded-2xl p-4 space-y-3 mb-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-white/45 font-semibold shrink-0">진행 상태</span>
                  <span className="text-white font-bold text-right">{selectedMeta.label}</span>
                </div>
                <div className="h-[1px] bg-white/5" />
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-white/45 font-semibold shrink-0">시공 지역</span>
                  <span className="text-white font-bold text-right break-keep">
                    {selectedRegionDisplay}
                  </span>
                </div>
                {selectedRegionRows.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {selectedRegionRows.map((item) => (
                      <li key={item.region} className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-white font-bold">{item.region}</span>
                        <span className="text-white/70">{SCHEDULE_STATUS_META[item.status].label}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] text-white/35 pt-1">
                  ※ 현장 보안 및 개인정보 보호를 위해 시·군·구 단위로만 공개됩니다.
                </p>
              </div>

              <SelectedDayWeather
                regions={regionsForDate(selectedDateKey)}
                weatherByKey={weatherByKey}
                dateKey={selectedDateKey}
                unmatched={weather?.unmatched ?? []}
              />

              <p className="text-xs sm:text-[13px] text-slate-300/80 leading-relaxed break-keep">
                {selectedResolved.status === 'unconfirmed' && monthlyFeed.isConnected
                  ? '이 날짜에 공개된 시공 일정이 없습니다. 등록되지 않은 날짜는 시공 가능으로 표시하지 않으며, 가능 여부는 상담으로 확인해 주세요.'
                  : selectedMeta.description}
              </p>
            </div>

            {/* 다가오는 시공 일정 목록 */}
            <div className="bg-[#020617]/75 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <span className="text-[#22C55E] text-[10px] font-black tracking-[0.35em] uppercase block">
                    UPCOMING
                  </span>
                  <h3 className="text-base sm:text-lg font-black text-white mt-0.5">
                    다가오는 시공 일정
                  </h3>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-bold text-slate-300">
                  {monthlyFeed.isConnected
                    ? `${upcomingDates.length}일`
                    : '일정 확인 필요'}
                </span>
              </div>

              {loadError ? (
                <p className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-sm text-white/60">
                  데이터베이스 연결을 확인한 뒤 다시 표시됩니다.
                </p>
              ) : monthlyFeed.isConnected && upcomingDates.length > 0 ? (
                <ul className="space-y-2.5">
                  {upcomingDates.map((date) => {
                    const dayItems = monthlyFeed.items.filter((item) => item.date === date);
                    const rows = publicRegionRows(dayItems);
                    const meta = SCHEDULE_STATUS_META[rows[0]?.status ?? 'scheduled'];
                    const region = rows.length > 1
                      ? `${rows[0].region} 외 ${rows.length - 1}개 지역`
                      : rows[0]?.region ?? '지역 확인 필요';
                    const parsed = parseDateKey(date);
                    const isSelected = date === selectedDateKey;

                    return (
                      <li key={date}>
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectDate(date, parsed.year, parsed.month)
                          }
                          className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#0F172A] border-[#22C55E]'
                              : 'bg-white/[0.03] border-white/5 hover:border-[#22C55E]/40 hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-white">
                              {formatShortKoreanDate(date)}
                            </p>
                            <p className="text-[12px] text-white/55 truncate mt-0.5">
                              {region}
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 ${meta.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            {meta.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="rounded-2xl bg-white/[0.03] border border-dashed border-white/10 p-5 text-center space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-extrabold text-slate-200">
                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                    <span>일정 확인 필요</span>
                  </div>
                  <p className="text-xs sm:text-[13px] text-white/60 leading-relaxed break-keep">
                    {monthlyFeed.isConnected
                      ? '다가오는 공개 일정이 없습니다. 일정이 등록되지 않은 날짜는 시공 가능으로 표시하지 않습니다.'
                      : '등록된 공개 일정이 없으면 해당 날짜는 일정 확인 필요로 표시됩니다.'}
                  </p>
                  <p className="text-[11px] text-white/35">
                    희망 시공일 및 지역(시·군·구)을 카카오톡으로 문의해 주세요.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function SelectedDayWeather({
  regions,
  weatherByKey,
  dateKey,
  unmatched,
}: {
  regions: string[];
  weatherByKey: Map<string, DailyWeather>;
  dateKey: string;
  unmatched: string[];
}) {
  if (regions.length === 0) return null;
  const rows = regions.map((region) => ({ region, day: weatherByKey.get(`${dateKey}|${region}`) }));
  const visible = rows.filter((row) => row.day);
  if (visible.length === 0 && !rows.some((row) => unmatched.includes(row.region))) return null;

  return (
    <div className="mb-4 space-y-2">
      {rows.map(({ region, day }) => {
        if (!day && !unmatched.includes(region)) return null;
        return (
        <div key={region} className="rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3">
          <p className="text-[11px] font-bold text-white/45">{day?.region ?? region}</p>
          {day ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white">
              <span className="inline-flex items-center gap-1.5 font-bold">
                <WeatherIcon kind={day.icon} className="h-5 w-5" />
                {day.label}
              </span>
              <TemperatureRange tmin={day.tmin} tmax={day.tmax} className="text-sm" />
              {day.pop !== null && <span className="font-bold text-[#93C5FD]">강수 {day.pop}%</span>}
            </div>
          ) : (
            <p className="mt-1 text-xs text-white/45">이 지역의 예보 지점을 찾지 못했습니다.</p>
          )}
          {day && (
            <p className="mt-1 text-[11px] leading-relaxed text-white/35">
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
