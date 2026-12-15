'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { coversDate } from '@/lib/admin/jobPeriod';
import { FieldJob } from '@/lib/admin/types';
import { workItemLabel } from '@/lib/admin/workItems';
import { SCHEDULE_STATUS_META } from '@/lib/schedule/types';
import { buildMonthCalendarCells, extractSiGunGu, getKoreaTodayKey, parseDateKey } from '@/lib/schedule/utils';
import { DEFAULT_WEATHER_REGION, DailyWeather, PublicWeatherResponse } from '@/lib/weather/types';

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function readMonth(value: string, today: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return parseDateKey(today);
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return parseDateKey(today);
  return { year, month };
}

export default function AdminScheduleCalendar({ initialMonth }: { initialMonth: string }) {
  const router = useRouter();
  const todayKey = useMemo(() => getKoreaTodayKey(), []);
  const parsed = readMonth(initialMonth, todayKey);
  const [jobs, setJobs] = useState<FieldJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [weather, setWeather] = useState<PublicWeatherResponse | null>(null);
  const [selectedDate, setSelectedDate] = useState(todayKey);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/jobs')
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setJobs([]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const cells = useMemo(
    () => buildMonthCalendarCells(parsed.year, parsed.month, todayKey),
    [parsed.year, parsed.month, todayKey],
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const cell of cells) {
      const count = jobs.filter((job) => coversDate(job.workDate, job.endDate, job.excludedDates, cell.dateKey)).length;
      if (count > 0) map.set(cell.dateKey, count);
    }
    return map;
  }, [cells, jobs]);

  const regionsByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const cell of cells) {
      if (cell.dateKey < todayKey) continue;
      const regions = new Set<string>();
      for (const job of jobs) {
        if (!coversDate(job.workDate, job.endDate, job.excludedDates, cell.dateKey)) continue;
        const region = extractSiGunGu(job.region);
        if (region) regions.add(region);
      }
      map.set(cell.dateKey, regions.size > 0 ? [...regions] : [DEFAULT_WEATHER_REGION]);
    }
    return map;
  }, [cells, jobs, todayKey]);

  const weatherKey = useMemo(() => {
    const regions = new Set<string>([DEFAULT_WEATHER_REGION]);
    for (const list of regionsByDate.values()) {
      for (const region of list) regions.add(region);
    }
    const from = cells[0]?.dateKey ?? '';
    const to = cells[cells.length - 1]?.dateKey ?? '';
    return from && to ? `${from}|${to}|${[...regions].sort().join(',')}` : '';
  }, [cells, regionsByDate]);

  useEffect(() => {
    if (!weatherKey) return;
    const [from, to, regions] = weatherKey.split('|');
    let cancelled = false;
    const params = new URLSearchParams({ from, to, regions });
    fetch(`/api/public/weather?${params.toString()}`, { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: PublicWeatherResponse) => {
        if (!cancelled) setWeather(data);
      })
      .catch(() => {
        if (!cancelled) setWeather(null);
      });
    return () => {
      cancelled = true;
    };
  }, [weatherKey]);

  const weatherByKey = useMemo(() => {
    const map = new Map<string, DailyWeather>();
    for (const day of weather?.days ?? []) map.set(`${day.date}|${day.requested}`, day);
    return map;
  }, [weather]);

  const openMonth = (year: number, month: number) => {
    router.replace(`/admin?month=${monthKey(year, month)}`);
  };

  const openDate = (dateKey: string) => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setSelectedDate(dateKey);
      return;
    }
    const params = new URLSearchParams({
      date: dateKey,
      filter: 'date',
      page: '1',
      month: monthKey(parsed.year, parsed.month),
    });
    router.push(`/admin/lookup?${params.toString()}`);
  };

  const selectedJobs = jobs.filter((job) => coversDate(job.workDate, job.endDate, job.excludedDates, selectedDate));

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.7fr)] lg:items-start lg:gap-4">
    <section className="rounded-3xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-black tracking-tight text-[#172B42]">{parsed.year}년 {parsed.month}월</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const today = parseDateKey(todayKey);
              openMonth(today.year, today.month);
            }}
            className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-bold text-[#172B42]"
          >
            오늘
          </button>
          <button type="button" aria-label="이전 달" onClick={() => openMonth(parsed.month === 1 ? parsed.year - 1 : parsed.year, parsed.month === 1 ? 12 : parsed.month - 1)} className="rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-xs font-bold">이전</button>
          <button type="button" aria-label="다음 달" onClick={() => openMonth(parsed.month === 12 ? parsed.year + 1 : parsed.year, parsed.month === 12 ? 1 : parsed.month + 1)} className="rounded-xl border border-[#E2E8F0] px-2.5 py-2 text-xs font-bold">다음</button>
        </div>
      </div>
      <p className="mb-3 text-[11px] leading-relaxed text-[#64748B]">
        <span className="font-bold text-[#172B42]">기본 날씨 기준: {DEFAULT_WEATHER_REGION}</span>
        <span className="mt-0.5 block">현장이 있는 날짜는 그 지역의 기상예보를 사용합니다. {loading ? '일정을 불러오는 중' : `등록 현장 ${jobs.length}건`}</span>
      </p>
      {weather?.reason && <p className="mb-3 text-[11px] leading-relaxed text-[#64748B]">{weather.reason}</p>}
      <div className="mb-1 grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_LABELS.map((label, index) => (
          <div key={label} className={`py-1 text-[11px] font-black ${index === 0 ? 'text-[#DC2626]' : index === 6 ? 'text-[#2563EB]' : 'text-[#64748B]'}`}>{label}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const count = counts.get(cell.dateKey) ?? 0;
          const region = regionsByDate.get(cell.dateKey)?.[0];
          const forecast = region ? weatherByKey.get(`${cell.dateKey}|${region}`) : undefined;
          const dayColor = cell.isToday
            ? 'text-[#15803D]'
            : !cell.isCurrentMonth || cell.isPast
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
              onClick={() => openDate(cell.dateKey)}
              className={`flex min-h-[76px] flex-col rounded-xl border p-1 text-left ${count > 0 ? 'border-[#BFDBFE] bg-[#EFF6FF]' : cell.isPast ? 'border-[#E2E8F0] bg-[#F8FAFC]' : 'border-[#BBF7D0] bg-[#F0FDF4]'} ${cell.isToday ? 'ring-2 ring-[#15803D]' : ''} ${cell.isCurrentMonth ? '' : 'opacity-60'}`}
            >
              <span className={`text-xs font-extrabold leading-none ${dayColor}`}>{cell.day}</span>
              {forecast && (
                <span className="mt-1 flex items-center gap-0.5">
                  <WeatherIcon kind={forecast.icon} tone="light" className="h-4 w-4 shrink-0" />
                  <span className="flex min-w-0 flex-col leading-none">
                    {forecast.tmax !== null && <span className="text-[10px] font-bold text-[#DC2626]">{forecast.tmax}°</span>}
                    {forecast.tmin !== null && <span className="text-[10px] font-bold text-[#0284C7]">{forecast.tmin}°</span>}
                  </span>
                </span>
              )}
              {forecast?.pop !== null && forecast?.pop !== undefined && <span className="text-[9px] font-bold leading-none text-[#2563EB]">강수 {forecast.pop}%</span>}
              {count > 1 && <span className="mt-auto text-[10px] font-black leading-none text-[#1D4ED8]">{count}건</span>}
              {count === 1 && <span className="mt-auto text-[10px] font-bold leading-none text-[#15803D]">일정</span>}
            </button>
          );
        })}
      </div>
    </section>
    <aside className="mt-3 hidden rounded-3xl border border-[#E2E8F0] bg-white p-3 lg:block">
      <h3 className="text-sm font-black">{selectedDate} 현장</h3>
      <ul className="mt-2 space-y-2">
        {selectedJobs.map((job) => {
          const items = (job.workItems?.length ? job.workItems : [job.method]).map((id) => workItemLabel(id)).join(', ');
          return (
            <li key={job.id} className="border-b border-[#E2E8F0] pb-2 text-xs">
              <p className="font-black">{job.siteName}</p>
              <p className="text-[#475569]">{job.region} · {job.startTime || '시간 미정'} · {items}</p>
              <p>{SCHEDULE_STATUS_META[job.status].label}</p>
            </li>
          );
        })}
        {selectedJobs.length === 0 && <li className="text-xs text-[#64748B]">이 날짜의 현장이 없습니다.</li>}
      </ul>
      <button type="button" className="mt-2 text-xs font-bold text-[#15803D]" onClick={() => router.push(`/admin/lookup?date=${selectedDate}&filter=date&page=1&month=${monthKey(parsed.year, parsed.month)}`)}>현장조회로 이동</button>
    </aside>
    </div>
  );
}
