'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import JobWeather from '@/components/admin/JobWeather';
import { accuracyGrade } from '@/lib/admin/geo';
import { addDays, coversDate, currentMonthRange, oneYearEnd, recentRange } from '@/lib/admin/jobPeriod';
import { compareJobs } from '@/lib/admin/scheduleOrder';
import { FieldJob } from '@/lib/admin/types';
import { workItemLabel } from '@/lib/admin/workItems';
import { naverDirectionsUrl, naverMapOpenUrl } from '@/lib/admin/naverMap';
import { getKoreaTodayKey } from '@/lib/schedule/utils';
import { SCHEDULE_STATUS_META } from '@/lib/schedule/types';
import { AdminWeatherPoint, AdminWeatherResponse } from '@/lib/weather/types';

const PAGE_SIZE = 10;

function periodLabel(job: FieldJob): string {
  const end = job.endDate || job.workDate;
  const excluded = job.excludedDates?.length ? ` · 제외 ${job.excludedDates.length}일` : '';
  return `${job.workDate}${end === job.workDate ? '' : ` ~ ${end}`}${excluded}`;
}

function itemLabel(job: FieldJob): string {
  const items = job.workItems?.length ? job.workItems : [job.method];
  return items.map((id) => (id === 'other' && job.methodDetail ? `기타 ${job.methodDetail}` : workItemLabel(id))).join(', ');
}

function stamp(iso: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

function Icon({ name }: { name: 'detail' | 'edit' | 'photo' | 'done' }) {
  const path = {
    detail: 'M4 6h10M4 9h10M4 12h6',
    edit: 'M9 4l3 3-6 6H3V10z',
    photo: 'M3 5h2l1-1h4l1 1h2v7H3zM8 10a2 2 0 100-4 2 2 0 000 4z',
    done: 'M3 8l3 3 6-6',
  }[name];
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3 shrink-0">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function overlapsPeriod(job: FieldJob, from: string, to: string): boolean {
  const start = job.workDate;
  const end = job.endDate && job.endDate >= start ? job.endDate : start;
  if (end < from || start > to) return false;
  const excluded = new Set(job.excludedDates ?? []);
  let cursor = start > from ? start : from;
  const last = end < to ? end : to;
  let guard = 0;
  while (cursor <= last && guard < 370) {
    if (!excluded.has(cursor)) return true;
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return false;
}

export default function JobLookup({
  date,
  filter,
  query,
  page,
  month,
  saved,
  from,
  to,
  canDelete = false,
}: {
  date: string;
  filter: string;
  query: string;
  page: number;
  month: string;
  saved: boolean;
  from: string;
  to: string;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const today = useMemo(() => getKoreaTodayKey(), []);
  const [jobs, setJobs] = useState<FieldJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(saved ? '현장 수정을 저장했습니다.' : '');
  const [keyword, setKeyword] = useState(query);
  const [rangeFrom, setRangeFrom] = useState(from);
  const [rangeTo, setRangeTo] = useState(to);
  const [panel, setPanel] = useState<'period' | 'filter' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [weatherByKey, setWeatherByKey] = useState<Record<string, AdminWeatherPoint>>({});

  const activeFilter = filter === 'today' || filter === 'upcoming' || filter === 'overdue' || filter === 'date' ? filter : 'all';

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
        setMessage('현장 목록을 불러오지 못했습니다.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const replaceQuery = (next: { date?: string; filter?: string; q?: string; page?: number; from?: string; to?: string }) => {
    const params = new URLSearchParams();
    const mergedDate = next.date ?? date;
    const mergedFilter = next.filter ?? activeFilter;
    const mergedQuery = next.q ?? query;
    const mergedPage = next.page ?? page;
    const mergedFrom = next.from ?? from;
    const mergedTo = next.to ?? to;
    if (mergedDate) params.set('date', mergedDate);
    if (mergedFilter && mergedFilter !== 'all') params.set('filter', mergedFilter);
    if (mergedQuery) params.set('q', mergedQuery);
    if (mergedFrom) params.set('from', mergedFrom);
    if (mergedTo) params.set('to', mergedTo);
    if (mergedPage > 1) params.set('page', String(mergedPage));
    if (month) params.set('month', month);
    router.replace(`/admin/lookup${params.size ? `?${params.toString()}` : ''}`);
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const digits = needle.replace(/\D/g, '');
    const searched = jobs.filter((job) => {
      if (!needle) return true;
      const phone = job.contactPhone ?? '';
      return job.siteName.toLowerCase().includes(needle)
        || (job.clientName ?? '').toLowerCase().includes(needle)
        || job.region.toLowerCase().includes(needle)
        || phone.toLowerCase().includes(needle)
        || (digits.length > 0 && phone.replace(/\D/g, '').includes(digits));
    });
    const openJobs = searched.filter((job) => job.status !== 'closed');
    const ranged = from && to ? openJobs.filter((job) => overlapsPeriod(job, from, to)) : openJobs;
    const narrowed = ranged.filter((job) => {
      const end = job.endDate || job.workDate;
      if (activeFilter === 'today') return coversDate(job.workDate, job.endDate, job.excludedDates, today);
      if (activeFilter === 'upcoming') return end >= today;
      if (activeFilter === 'overdue') return end < today;
      if (activeFilter === 'date' && date) return coversDate(job.workDate, job.endDate, job.excludedDates, date);
      return true;
    });
    return [...narrowed].sort(compareJobs);
  }, [jobs, query, activeFilter, date, today, from, to]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(Math.max(page, 1), pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const weatherPoints = useMemo(
    () => visible.map((job) => ({
      date: activeFilter === 'date' && date ? date : job.workDate,
      region: job.region,
    })),
    [filtered, currentPage, activeFilter, date],
  );

  useEffect(() => {
    if (weatherPoints.length === 0) return;
    let active = true;
    fetch('/api/admin/weather', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points: weatherPoints }),
    })
      .then((response) => response.json())
      .then((data: AdminWeatherResponse) => {
        if (!active) return;
        const next: Record<string, AdminWeatherPoint> = {};
        for (const point of data.points ?? []) next[`${point.date}|${point.requested}`] = point;
        setWeatherByKey(next);
      })
      .catch(() => {
        if (active) setWeatherByKey({});
      });
    return () => {
      active = false;
    };
  }, [weatherPoints]);

  const reload = async () => {
    const response = await fetch('/api/admin/jobs');
    const data = await response.json();
    setJobs(Array.isArray(data.jobs) ? data.jobs : []);
  };

  const edit = (job: FieldJob) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (activeFilter !== 'all') params.set('filter', activeFilter);
    if (query) params.set('q', query);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (currentPage > 1) params.set('page', String(currentPage));
    if (month) params.set('month', month);
    const back = `/admin/lookup${params.size ? `?${params.toString()}` : ''}`;
    router.push(`/admin/jobs?edit=${job.id}&return=${encodeURIComponent(back)}`);
  };

  const remove = async (job: FieldJob) => {
    const reason = window.prompt(`${job.siteName} 현장을 목록에서 제외합니다. 삭제 사유를 입력하세요.`);
    if (!reason || reason.trim().length < 2) return;
    const siteName = window.prompt('확인을 위해 현장명을 그대로 입력하세요.', job.siteName);
    if (siteName == null) return;
    let voidSettlement = false;
    const response = await fetch(`/api/admin/jobs/${job.id}/lifecycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', reason: reason.trim(), siteName: siteName.trim(), voidSettlement }),
    });
    const data = await response.json();
    if (!response.ok && String(data.error ?? '').includes('확정 정산')) {
      voidSettlement = window.confirm('확정 정산이 있습니다. 정산을 취소하고 삭제 이력을 남긴 뒤 목록에서 제외할까요? 사진과 대금 기록은 지우지 않습니다.');
      if (!voidSettlement) {
        setMessage(data.error);
        return;
      }
      const retry = await fetch(`/api/admin/jobs/${job.id}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', reason: reason.trim(), siteName: siteName.trim(), voidSettlement: true }),
      });
      const retryData = await retry.json();
      if (!retry.ok) {
        setMessage(retryData.error ?? '삭제하지 못했습니다.');
        return;
      }
    } else if (!response.ok) {
      setMessage(data.error ?? '삭제하지 못했습니다.');
      return;
    }
    setMessage('현장을 목록에서 제외했습니다. 사진과 기록은 남아 있습니다.');
    setOpenId(null);
    await reload();
  };

  const complete = async (job: FieldJob) => {
    if (!window.confirm(`${job.siteName} 현장을 시공 완료로 처리할까요?`)) return;
    const response = await fetch(`/api/admin/jobs/${job.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...job,
        status: 'closed',
        naverMapUrl: job.naverMapUrl ?? '',
        internalMemo: job.internalMemo ?? '',
        endDate: job.endDate || job.workDate,
        excludedDates: job.excludedDates ?? [],
        locationNote: job.locationNote ?? '',
        startTime: job.startTime ?? '',
        endTime: job.endTime ?? '',
        workItems: job.workItems?.length ? job.workItems : [job.method],
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '시공 완료로 바꾸지 못했습니다.');
      return;
    }
    setMessage('이 현장만 시공 완료로 저장했습니다.');
    await reload();
  };

  const move = async (job: FieldJob, direction: 'up' | 'down') => {
    const response = await fetch('/api/admin/jobs/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: job.id, direction }),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '작업 순서를 바꾸지 못했습니다.');
      return;
    }
    await reload();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-black text-[#172B42]">현장조회</h2>
        <Link href={`/admin${month ? `?month=${month}` : ''}`} className="text-xs font-bold text-[#15803D]">일정으로</Link>
      </div>
      {activeFilter === 'date' && date && (
        <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-bold text-[#172B42]">
          {date} 시공 현장
          <button type="button" className="ml-2 text-xs font-bold text-[#15803D]" onClick={() => replaceQuery({ date: '', filter: 'all', page: 1 })}>날짜 필터 해제</button>
        </p>
      )}
      {message && <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#172B42]">{message}</p>}
      <div className="flex gap-1">
        <button type="button" onClick={() => setPanel(panel === 'period' ? null : 'period')} className="h-8 flex-1 rounded-full border border-[#E2E8F0] bg-white text-[11px] font-bold text-[#172B42]">{from && to ? `${from.slice(5)}~${to.slice(5)}` : '조회 기간'}</button>
        <button type="button" onClick={() => setPanel(panel === 'filter' ? null : 'filter')} className="h-8 flex-1 rounded-full border border-[#E2E8F0] bg-white text-[11px] font-bold text-[#172B42]">{activeFilter === 'today' ? '오늘' : activeFilter === 'upcoming' ? '시공 예정' : activeFilter === 'overdue' ? '지난 미완료' : activeFilter === 'date' ? '날짜' : '필터'}</button>
      </div>
      {panel === 'period' && (
        <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-white p-2">
          <div className="flex flex-wrap gap-1">
            {[
              ['7일', recentRange(today, 7)],
              ['30일', recentRange(today, 30)],
              ['이번 달', currentMonthRange(today)],
            ].map(([label, range]) => {
              const value = range as { from: string; to: string };
              return (
                <button key={String(label)} type="button" onClick={() => { setPanel(null); replaceQuery({ from: value.from, to: value.to, page: 1 }); }} className="rounded-full border border-[#E2E8F0] px-2 py-1 text-[11px] font-bold">{label as string}</button>
              );
            })}
            <button type="button" onClick={() => replaceQuery({ from: '', to: '', page: 1 })} className="rounded-full border border-[#E2E8F0] px-2 py-1 text-[11px] font-bold">전체 기간</button>
          </div>
          <form className="grid grid-cols-[1fr_1fr_auto] gap-1" onSubmit={(event) => {
            event.preventDefault();
            if (!rangeFrom || !rangeTo || rangeTo < rangeFrom) {
              setMessage('종료일은 시작일보다 이전일 수 없습니다.');
              return;
            }
            if (rangeTo > oneYearEnd(rangeFrom)) {
              setMessage('조회 기간은 1년을 넘길 수 없습니다.');
              return;
            }
            setMessage('');
            setPanel(null);
            replaceQuery({ from: rangeFrom, to: rangeTo, page: 1 });
          }}>
            <input type="date" aria-label="조회 시작일" value={rangeFrom} max={rangeTo || undefined} onChange={(event) => {
              const next = event.target.value;
              setRangeFrom(next);
              if (next && rangeTo && rangeTo < next) setRangeTo(next);
            }} className="min-w-0 rounded-lg border border-[#E2E8F0] px-2 py-1 text-xs" />
            <input type="date" aria-label="조회 종료일" min={rangeFrom || undefined} max={rangeFrom ? oneYearEnd(rangeFrom) : undefined} value={rangeTo} onChange={(event) => {
              const next = event.target.value;
              if (rangeFrom && next && next < rangeFrom) return;
              setRangeTo(next);
            }} className="min-w-0 rounded-lg border border-[#E2E8F0] px-2 py-1 text-xs" />
            <button type="submit" className="rounded-lg bg-[#15803D] px-2 text-[11px] font-black text-white">적용</button>
          </form>
        </div>
      )}
      {panel === 'filter' && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-[#E2E8F0] bg-white p-2">
          {[
            ['all', '전체'],
            ['today', '오늘'],
            ['upcoming', '시공 예정'],
            ['overdue', '지난 미완료'],
          ].map(([id, label]) => (
            <button key={id} type="button" onClick={() => { setPanel(null); replaceQuery({ filter: id, date: '', page: 1 }); }} className={`rounded-full border px-2 py-1 text-[11px] font-bold ${activeFilter === id ? 'border-[#15803D] text-[#15803D]' : 'border-[#E2E8F0] text-[#475569]'}`}>{label}</button>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          replaceQuery({ q: keyword.trim(), page: 1 });
        }}
      >
        <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="현장명, 업체명, 담당자, 지역, 연락처" aria-label="현장 검색" className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#172B42] outline-none" />
        <button type="submit" className="shrink-0 rounded-xl bg-[#15803D] px-3 py-2 text-xs font-black text-white">검색</button>
      </form>
      {loading ? <p className="text-sm text-[#64748B]">불러오는 중...</p> : visible.length === 0 ? (
        <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-4 text-center text-sm text-[#64748B]">조건에 맞는 현장이 없습니다.</p>
      ) : (
        <>
        <div className="admin-scroll hidden rounded-xl border border-[#E2E8F0] bg-white lg:block">
          <table className="admin-table">
            <thead>
              <tr>
                <th>시공기간</th>
                <th>현장명</th>
                <th>업체명</th>
                <th>지역</th>
                <th>시공항목</th>
                <th>시작시간</th>
                <th>진행상태</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((job) => {
                const status = SCHEDULE_STATUS_META[job.status];
                return (
                  <tr key={job.id}>
                    <td>{periodLabel(job)}</td>
                    <td className="font-bold">{job.siteName}</td>
                    <td>{job.clientName || '-'}</td>
                    <td>{job.region}</td>
                    <td>{itemLabel(job)}</td>
                    <td>{job.startTime || '미정'}</td>
                    <td>{status.label}</td>
                    <td>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setOpenId(openId === job.id ? null : job.id)} className="rounded border border-[#E2E8F0] px-1.5 py-1 text-[11px] font-bold">상세</button>
                        <button type="button" onClick={() => edit(job)} className="rounded border border-[#E2E8F0] px-1.5 py-1 text-[11px] font-bold">수정</button>
                        <button type="button" onClick={() => router.push(`/admin/photos?job=${job.id}`)} className="rounded border border-[#E2E8F0] px-1.5 py-1 text-[11px] font-bold">사진</button>
                        <button type="button" onClick={() => void complete(job)} className="rounded border border-[#15803D] px-1.5 py-1 text-[11px] font-bold text-[#15803D]">시공완료</button>
                        {canDelete && <button type="button" onClick={() => void remove(job)} className="rounded border border-[#FECACA] px-1.5 py-1 text-[11px] font-bold text-[#B91C1C]">삭제</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className="space-y-2 lg:hidden">
          {visible.map((job) => {
            const open = openId === job.id;
            const status = SCHEDULE_STATUS_META[job.status];
            const weatherDate = activeFilter === 'date' && date ? date : job.workDate;
            const siblings = filtered.filter((item) => item.workDate === job.workDate);
            const index = siblings.findIndex((item) => item.id === job.id);
            const queryText = [job.siteName, job.addressDetail].filter(Boolean).join(' ');
            const openUrl = job.naverMapUrl || (queryText ? naverMapOpenUrl(queryText) : '');
            const directionsUrl = job.latitude != null && job.longitude != null
              ? naverDirectionsUrl(queryText || job.siteName, String(job.longitude), String(job.latitude))
              : naverDirectionsUrl(queryText || job.siteName);
            return (
              <li key={job.id} className="rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black leading-tight text-[#172B42]">{job.siteName}</p>
                    <p className="truncate text-[11px] leading-tight text-[#475569]">{periodLabel(job)} · {job.region}</p>
                    <p className="truncate text-[11px] leading-tight text-[#64748B]">{itemLabel(job)} · {job.startTime || '시간 미정'} · {status.label}</p>
                  </div>
                </div>
                <div className="mt-1 flex flex-nowrap items-center gap-1 overflow-x-auto">
                  <button type="button" onClick={() => setOpenId(open ? null : job.id)} className="field-action inline-flex h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-3 text-sm font-bold text-[#172B42]"><Icon name="detail" />{open ? '닫기' : '상세'}</button>
                  <button type="button" onClick={() => edit(job)} className="field-action inline-flex h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-3 text-sm font-bold text-[#172B42]"><Icon name="edit" />수정</button>
                  <button type="button" onClick={() => router.push(`/admin/photos?job=${job.id}`)} className="field-action inline-flex h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-3 text-sm font-bold text-[#172B42]"><Icon name="photo" />사진</button>
                  {job.contactPhone && <a href={`tel:${job.contactPhone.replace(/[^\d+]/g, '')}`} className="field-action inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-[#15803D] px-3 text-sm font-bold text-[#15803D]">전화</a>}
                  <button type="button" onClick={() => void complete(job)} className="field-action inline-flex h-11 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#15803D] px-3 text-sm font-bold text-[#15803D]"><Icon name="done" />시공완료</button>
                </div>
                {open && (
                  <div className="mt-2 space-y-2 border-t border-[#E2E8F0] pt-2 text-sm text-[#172B42]">
                    {job.clientName && <p>업체·담당자 {job.clientName}</p>}
                    {job.contactPhone && <a href={`tel:${job.contactPhone.replace(/[^\d+]/g, '')}`} className="inline-block font-bold text-[#15803D]">{job.contactPhone}</a>}
                    {job.addressDetail && <p>주소 {job.addressDetail}</p>}
                    {job.locationNote && <p>상세 위치 {job.locationNote}</p>}
                    {job.latitude != null && job.longitude != null && <p className="text-xs text-[#64748B]">위치 확정{job.locationAccuracyM == null ? '' : ` · 오차 ${Math.round(job.locationAccuracyM)}m · ${accuracyGrade(job.locationAccuracyM)}`}</p>}
                    <p>기간 {periodLabel(job)}{job.excludedDates?.length ? ` (${job.excludedDates.join(', ')})` : ''}</p>
                    {job.internalMemo && <p className="whitespace-pre-wrap">특이사항 {job.internalMemo}</p>}
                    <p className="text-xs leading-relaxed text-[#64748B]">
                      {job.createdByName ? `등록 ${job.createdByName}` : '등록자 없음'}
                      {job.createdAt ? ` · ${stamp(job.createdAt)}` : ''}
                      {job.updatedByName ? ` · 수정 ${job.updatedByName} · ${stamp(job.updatedAt)}` : ''}
                    </p>
                    <JobWeather point={weatherByKey[`${weatherDate}|${job.region.trim()}`]} />
                    <div className="flex flex-wrap gap-2">
                      {openUrl && <a href={openUrl} target="_blank" rel="noopener noreferrer" className="field-action inline-flex h-11 items-center rounded-lg border border-[#E2E8F0] px-3 text-sm font-bold">지도 열기</a>}
                      {directionsUrl && <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="field-action inline-flex h-11 items-center rounded-lg border border-[#E2E8F0] px-3 text-sm font-bold">길찾기</a>}
                      <button type="button" disabled={index <= 0} onClick={() => void move(job, 'up')} className="rounded-lg border border-[#E2E8F0] px-2.5 py-2 text-[11px] font-bold disabled:opacity-30">위로</button>
                      <button type="button" disabled={index === siblings.length - 1} onClick={() => void move(job, 'down')} className="rounded-lg border border-[#E2E8F0] px-2.5 py-2 text-[11px] font-bold disabled:opacity-30">아래로</button>
                      {canDelete && <button type="button" onClick={() => void remove(job)} className="rounded-lg border border-[#FECACA] px-2.5 py-2 text-[11px] font-bold text-[#B91C1C]">삭제</button>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        </>
      )}
      {openId && visible.some((job) => job.id === openId) && (
        <aside className="hidden rounded-xl border border-[#E2E8F0] bg-white p-3 text-sm lg:block">
          {visible.filter((job) => job.id === openId).map((job) => (
            <div key={job.id} className="space-y-1">
              <p className="font-black">{job.siteName}</p>
              <p>{job.clientName || '업체 없음'} · {job.contactPhone || '연락처 없음'}</p>
              <p>{job.addressDetail || '주소 없음'} {job.locationNote}</p>
              <p>{periodLabel(job)} · {job.startTime || '시간 미정'} · {SCHEDULE_STATUS_META[job.status].label}</p>
              <p>{itemLabel(job)}</p>
              {job.internalMemo && <p className="whitespace-pre-wrap">{job.internalMemo}</p>}
            </div>
          ))}
        </aside>
      )}
      {pageCount > 1 && (
        <div className="flex items-center justify-between text-sm font-bold text-[#172B42]">
          <button type="button" disabled={currentPage <= 1} onClick={() => replaceQuery({ page: currentPage - 1 })} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 disabled:opacity-30">이전</button>
          <span>{currentPage} / {pageCount}</span>
          <button type="button" disabled={currentPage >= pageCount} onClick={() => replaceQuery({ page: currentPage + 1 })} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 disabled:opacity-30">다음</button>
        </div>
      )}
    </div>
  );
}
