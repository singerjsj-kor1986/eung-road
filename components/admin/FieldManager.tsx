'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SCHEDULE_STATUS_META } from '@/lib/schedule/types';
import { extractSiGunGu, getKoreaTodayKey } from '@/lib/schedule/utils';
import { coversDate, normalizePeriod } from '@/lib/admin/jobPeriod';
import { FieldJob, FieldJobInput, LEGACY_SITE_ITEMS, SITE_ITEMS, WorkItemId } from '@/lib/admin/types';
import { normalizeWorkItems, primaryWorkMethod, workItemLabel } from '@/lib/admin/workItems';
import { compareJobs, findTimeOverlaps } from '@/lib/admin/scheduleOrder';
import { naverDirectionsUrl, naverMapOpenUrl } from '@/lib/admin/naverMap';
import LocationFields from '@/components/admin/LocationFields';
import { accuracyGrade } from '@/lib/admin/geo';
import { applyPhoneEdit } from '@/lib/admin/phone';
import { AdminWeatherPoint, AdminWeatherResponse } from '@/lib/weather/types';
import JobWeather from '@/components/admin/JobWeather';
import { PhotoBoard } from '@/components/admin/PhotoManager';

type Mode = 'today' | 'jobs' | 'schedule' | 'photos' | 'completed';

const EMPTY = (today: string): FieldJobInput => ({
  workDate: today,
  endDate: today,
  excludedDates: [],
  region: '',
  addressDetail: '',
  locationNote: '',
  latitude: null,
  longitude: null,
  locationAccuracyM: null,
  siteName: '',
  clientName: '',
  contactPhone: '',
  method: 'fusion',
  workItems: ['fusion'],
  siteMethod: 'fusion',
  methodDetail: '',
  status: 'scheduled',
  naverMapUrl: '',
  internalMemo: '',
  isPublic: false,
  startTime: '',
  endTime: '',
  workOrder: 1,
});

const inputClass =
  'w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2.5 text-base text-white outline-none focus:border-[#22C55E]';

function methodLabel(job: Pick<FieldJob, 'workItems' | 'method' | 'methodDetail'>) {
  const items = job.workItems?.length ? job.workItems : [job.method];
  return items.map((id) => (id === 'other' && job.methodDetail ? `기타 ${job.methodDetail}` : workItemLabel(id))).join(', ');
}

function withItems(workItems: WorkItemId[], methodDetail: string): Pick<FieldJobInput, 'workItems' | 'method' | 'siteMethod' | 'methodDetail'> {
  const items = normalizeWorkItems(workItems);
  return {
    workItems: items,
    method: primaryWorkMethod(items),
    siteMethod: items[0] ?? 'other',
    methodDetail: items.includes('other') ? methodDetail : '',
  };
}

function locationText(region: string, address: string): string {
  if (!address) return region;
  if (!region || address.includes(region)) return address;
  return `${region} ${address}`;
}

function jobToInput(job: FieldJob, status: FieldJob['status'] = job.status): FieldJobInput {
  return {
    workDate: job.workDate,
    endDate: job.endDate || job.workDate,
    excludedDates: job.excludedDates ?? [],
    region: job.region,
    addressDetail: locationText(job.region, job.addressDetail),
    locationNote: job.locationNote ?? '',
    latitude: job.latitude ?? null,
    longitude: job.longitude ?? null,
    locationAccuracyM: job.locationAccuracyM ?? null,
    siteName: job.siteName,
    clientName: job.clientName ?? '',
    contactPhone: job.contactPhone ?? '',
    ...withItems(job.workItems?.length ? job.workItems : [job.method], job.methodDetail ?? ''),
    status,
    naverMapUrl: job.naverMapUrl ?? '',
    internalMemo: job.internalMemo ?? '',
    isPublic: job.isPublic,
    startTime: job.startTime ?? '',
    endTime: job.endTime ?? '',
    workOrder: job.workOrder || 1,
  };
}

function koreaStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function splitClock(value: string): { meridiem: '' | 'am' | 'pm'; hour: string; minute: string } {
  if (!/^\d{2}:\d{2}$/.test(value)) return { meridiem: '', hour: '', minute: '00' };
  const hour24 = Number(value.slice(0, 2));
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { meridiem: hour24 < 12 ? 'am' : 'pm', hour: String(hour12), minute: value.slice(3) };
}

function joinClock(meridiem: 'am' | 'pm', hour: string, minute: string): string {
  const hour12 = Number(hour);
  const hour24 = meridiem === 'pm' ? (hour12 % 12) + 12 : hour12 % 12;
  return `${String(hour24).padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

function periodText(start: string, end: string, excluded: string[]): string {
  try {
    const period = normalizePeriod(start, end || start, excluded);
    if (period.spanDays === period.workDays) return `전체 ${period.spanDays}일 · 시공 예정 ${period.workDays}일`;
    return `전체 ${period.spanDays}일 · 시공 제외 ${period.excludedDates.length}일 · 시공 예정 ${period.workDays}일`;
  } catch (error) {
    return error instanceof Error ? error.message : '';
  }
}

function StartTimeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const clock = splitClock(value);
  const apply = (meridiem: '' | 'am' | 'pm', hour: string, minute: string) => {
    if (!meridiem || !hour) {
      onChange('');
      return;
    }
    onChange(joinClock(meridiem, hour, minute || '00'));
  };
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-bold text-white/55">2. 시작 시간</legend>
      <div className="grid grid-cols-3 gap-2">
        <select className={inputClass} value={clock.meridiem} aria-label="오전 오후" onChange={(event) => apply(event.target.value as '' | 'am' | 'pm', clock.hour || '8', clock.minute || '00')}>
          <option value="">미정</option>
          <option value="am">오전</option>
          <option value="pm">오후</option>
        </select>
        <select className={inputClass} value={clock.hour} aria-label="시" disabled={!clock.meridiem} onChange={(event) => apply(clock.meridiem, event.target.value, clock.minute || '00')}>
          <option value="">시</option>
          {Array.from({ length: 12 }, (_, index) => String(index + 1)).map((hour) => <option key={hour} value={hour}>{hour}시</option>)}
        </select>
        <select className={inputClass} value={clock.minute} aria-label="분" disabled={!clock.meridiem} onChange={(event) => apply(clock.meridiem || 'am', clock.hour || '8', event.target.value)}>
          {['00', '10', '20', '30', '40', '50'].concat(clock.minute && !['00', '10', '20', '30', '40', '50'].includes(clock.minute) ? [clock.minute] : []).sort().map((minute) => (
            <option key={minute} value={minute}>{minute}분</option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-[11px] text-white/45">{value ? `${value} (24시간)` : '시작 시간 미정'}</p>
    </fieldset>
  );
}

function safeLookupReturn(value: string): string | null {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!decoded.startsWith('/admin/lookup')) return null;
  if (decoded.startsWith('//') || decoded.includes('://') || decoded.includes('\\')) return null;
  return decoded;
}

export default function FieldManager({ mode, editId = '', returnTo = '' }: { mode: Mode; editId?: string; returnTo?: string }) {
  const router = useRouter();
  const today = useMemo(() => getKoreaTodayKey(), []);
  const [configured, setConfigured] = useState(false);
  const [jobs, setJobs] = useState<FieldJob[]>([]);
  const [form, setForm] = useState<FieldJobInput>(EMPTY(today));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [weatherByKey, setWeatherByKey] = useState<Record<string, AdminWeatherPoint>>({});
  const [weatherNotice, setWeatherNotice] = useState<string | null>(null);
  const [photoJobId, setPhotoJobId] = useState<string | null>(null);
  const [orderReady, setOrderReady] = useState(true);
  const [excludeDraft, setExcludeDraft] = useState('');
  const phoneRef = useRef<HTMLInputElement>(null);
  const phoneCaret = useRef<number | null>(null);
  const skipDraftWrite = useRef(true);
  const appliedEdit = useRef('');

  const load = async () => {
    setLoading(true);
    const response = await fetch('/api/admin/jobs');
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '현장 목록을 불러오지 못했습니다.');
      setLoading(false);
      return;
    }
    setConfigured(Boolean(data.configured));
    setOrderReady(data.orderReady !== false);
    setJobs(data.jobs ?? []);
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    fetch('/api/admin/jobs')
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setMessage(data.error ?? '현장 목록을 불러오지 못했습니다.');
        } else {
          const nextJobs = (data.jobs ?? []) as FieldJob[];
          setConfigured(Boolean(data.configured));
          setOrderReady(data.orderReady !== false);
          setJobs(nextJobs);
        }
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
  }, [mode]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('job');
    const timer = window.setTimeout(() => setPhotoJobId(id), 0);
    return () => window.clearTimeout(timer);
  }, [mode]);

  useEffect(() => {
    if (mode === 'photos' || loading || jobs.length === 0) return;
    let active = true;
    const points = jobs.map((job) => ({ date: job.workDate, region: job.region }));
    fetch('/api/admin/weather', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points }),
    })
      .then((response) => response.json().then((data) => ({ ok: response.ok, data: data as AdminWeatherResponse })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setWeatherByKey({});
          setWeatherNotice(data.reason ?? '기상예보를 불러오지 못했습니다. 현장 목록은 그대로 사용할 수 있습니다.');
          return;
        }
        const next: Record<string, AdminWeatherPoint> = {};
        for (const point of data.points ?? []) next[`${point.date}|${point.requested}`] = point;
        setWeatherByKey(next);
        setWeatherNotice(data.available ? null : data.reason);
      })
      .catch(() => {
        if (!active) return;
        setWeatherNotice('기상예보를 불러오지 못했습니다. 현장 목록은 그대로 사용할 수 있습니다.');
      });
    return () => {
      active = false;
    };
  }, [jobs, loading, mode]);

  const todayJobs = jobs.filter((job) => coversDate(job.workDate, job.endDate, job.excludedDates, today)).sort(compareJobs);
  const upcomingJobs = jobs
    .filter((job) => job.workDate >= today && (job.endDate || job.workDate) >= today && job.status !== 'closed')
    .sort(compareJobs);
  const completedJobs = jobs.filter((job) => job.status === 'closed').sort(compareJobs);

  const visibleJobs =
    mode === 'today' ? todayJobs : mode === 'completed' ? completedJobs : mode === 'schedule' ? upcomingJobs : jobs;

  const update = (key: keyof FieldJobInput, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const editPhone = (event: React.ChangeEvent<HTMLInputElement>) => {
    const cursor = event.target.selectionStart ?? event.target.value.length;
    const next = applyPhoneEdit(form.contactPhone, event.target.value, cursor);
    if (next.value === form.contactPhone) {
      event.target.value = next.value;
      event.target.setSelectionRange(next.caret, next.caret);
      return;
    }
    phoneCaret.current = next.caret;
    update('contactPhone', next.value);
  };

  useLayoutEffect(() => {
    const input = phoneRef.current;
    const caret = phoneCaret.current;
    if (!input || caret == null || document.activeElement !== input) return;
    input.setSelectionRange(caret, caret);
    phoneCaret.current = null;
  }, [form.contactPhone]);

  useEffect(() => {
    skipDraftWrite.current = true;
  }, [mode, editId]);

  useEffect(() => {
    if (mode !== 'jobs' || editId || typeof window === 'undefined') return;
    const raw = sessionStorage.getItem('field-admin-draft:new');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as FieldJobInput;
      if (parsed && typeof parsed.siteName === 'string' && typeof parsed.workDate === 'string') {
        setForm({ ...EMPTY(today), ...parsed });
      }
    } catch {
      sessionStorage.removeItem('field-admin-draft:new');
    }
  }, [mode, editId, today]);

  useEffect(() => {
    if (mode !== 'jobs' || !editId || loading) return;
    if (appliedEdit.current === editId) return;
    appliedEdit.current = editId;
    const raw = sessionStorage.getItem(`field-admin-draft:${editId}`);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as FieldJobInput;
        if (parsed && typeof parsed.siteName === 'string') {
          setEditingId(editId);
          setForm({ ...EMPTY(today), ...parsed });
          return;
        }
      } catch {
        sessionStorage.removeItem(`field-admin-draft:${editId}`);
      }
    }
    const job = jobs.find((item) => item.id === editId);
    if (!job) return;
    setEditingId(job.id);
    setForm(jobToInput(job));
  }, [mode, editId, jobs, loading, today]);

  useEffect(() => {
    if (mode !== 'jobs') return;
    if (skipDraftWrite.current) {
      skipDraftWrite.current = false;
      return;
    }
    const key = editingId ? `field-admin-draft:${editingId}` : 'field-admin-draft:new';
    sessionStorage.setItem(key, JSON.stringify(form));
  }, [form, mode, editingId]);

  const toggleWorkItem = (id: WorkItemId) => {
    setForm((current) => {
      const next = current.workItems.includes(id)
        ? current.workItems.filter((item) => item !== id)
        : [...current.workItems, id];
      return { ...current, ...withItems(next, current.methodDetail) };
    });
  };

  const pasteMapLink = async () => {
    try {
      const text = await navigator.clipboard.readText();
      update('naverMapUrl', text.trim());
      setMessage('지도 링크를 붙여넣었습니다. 저장 전에 주소를 확인하세요.');
    } catch {
      setMessage('클립보드를 읽지 못했습니다. 링크를 직접 붙여넣으세요.');
    }
  };

  const startEdit = (job: FieldJob) => {
    router.push(`/admin/jobs?edit=${job.id}`);
  };

  const save = async () => {
    setMessage('');
    const response = await fetch(editingId ? `/api/admin/jobs/${editingId}` : '/api/admin/jobs', {
      method: editingId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '저장하지 못했습니다.');
      return;
    }
    const savedId = editingId;
    sessionStorage.removeItem('field-admin-draft:new');
    if (savedId) sessionStorage.removeItem(`field-admin-draft:${savedId}`);
    setEditingId(null);
    setForm(EMPTY(today));
    const back = safeLookupReturn(returnTo);
    if (savedId && back) {
      router.push(back.includes('?') ? `${back}&saved=1` : `${back}?saved=1`);
      return;
    }
    const warnings = Array.isArray(data.warnings) ? data.warnings.filter(Boolean).join(' ') : '';
    setMessage(`저장했습니다. 다음 현장을 등록할 수 있습니다. 홈페이지에는 공개 현장의 날짜, 시·군·구, 상태만 전달됩니다.${warnings ? ` ${warnings}` : ''}`);
    await load();
  };

  const moveOrder = async (job: FieldJob, direction: 'up' | 'down') => {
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
    await load();
  };

  const completeJob = async (job: FieldJob) => {
    if (!window.confirm(`${job.siteName} 현장을 시공 완료로 처리할까요?`)) return;
    const response = await fetch(`/api/admin/jobs/${job.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jobToInput(job, 'closed')),
    });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '시공 완료로 바꾸지 못했습니다.');
      return;
    }
    setMessage('이 현장만 시공 완료로 저장했습니다. 같은 날짜의 다른 현장은 그대로입니다.');
    await load();
  };

  const openPhotos = (job: FieldJob) => {
    router.push(`/admin/photos?job=${job.id}`);
  };

  const remove = async (job: FieldJob) => {
    if (!window.confirm(`${job.siteName} 현장을 삭제할까요?`)) return;
    const response = await fetch(`/api/admin/jobs/${job.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '삭제하지 못했습니다.');
      return;
    }
    if (editingId === job.id) {
      setEditingId(null);
      setForm(EMPTY(today));
    }
    await load();
  };

  return (
    <div className="space-y-4">
      {!configured && !loading && (
        <div className="rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">
          데이터베이스가 연결되지 않았습니다. 화면은 확인할 수 있지만 현장은 저장되지 않으며, 예시 데이터도 만들지 않습니다.
        </div>
      )}
      {configured && !orderReady && !loading && (
        <div className="rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">
          작업 순서와 시간을 저장하려면 Supabase SQL Editor에서 supabase/work-order.sql 을 한 번 실행하세요. 그 전까지도 같은 날짜의 현장 등록은 가능합니다.
        </div>
      )}
      {weatherNotice && (
        <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-white/70">
          {weatherNotice}
        </p>
      )}
      {message && (
        <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-white/80">
          {message}
        </p>
      )}

      {mode === 'today' && (
        <>
          <SectionTitle title="오늘의 현장" count={todayJobs.length} />
          <JobList jobs={todayJobs} loading={loading} onEdit={startEdit} onDelete={remove} onPhotos={openPhotos} onMove={moveOrder} onComplete={completeJob} weatherByKey={weatherByKey} />
          <SectionTitle title="다가오는 현장" count={upcomingJobs.length} />
          <JobList jobs={upcomingJobs} loading={loading} onEdit={startEdit} onDelete={remove} onPhotos={openPhotos} onMove={moveOrder} onComplete={completeJob} weatherByKey={weatherByKey} />
        </>
      )}

      {mode === 'jobs' && (
        <form
          className="space-y-2.5 rounded-2xl border border-white/10 bg-[#020617] p-3 lg:grid lg:grid-cols-2 lg:gap-x-4 lg:space-y-0"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="flex items-center justify-between lg:col-span-2">
            <h2 className="text-lg font-black">{editingId ? '현장 수정' : '현장 등록'}</h2>
            {editingId && (
              <button
                type="button"
                className="text-xs font-bold text-white/50"
                onClick={() => {
                  if (editingId) sessionStorage.removeItem(`field-admin-draft:${editingId}`);
                  setEditingId(null);
                  setForm(EMPTY(today));
                  setExcludeDraft('');
                  router.replace('/admin/jobs');
                }}
              >
                새로 등록
              </button>
            )}
          </div>
          <p className="rounded-xl bg-white/5 px-3 py-2 text-xs leading-relaxed text-white/70 lg:col-span-2">내부 정보. 현장명, 업체, 연락처, 주소, 좌표, 시공 항목, 특이사항은 홈페이지에 공개되지 않습니다.</p>
          <fieldset className="space-y-1.5 lg:col-span-2">
            <legend className="text-xs font-bold text-white/55">1. 시공 기간</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-bold text-white/45">
                시작일
                <input
                  className={`${inputClass} mt-1`}
                  type="date"
                  value={form.workDate}
                  onChange={(event) => {
                    const workDate = event.target.value;
                    setForm((current) => {
                      const endDate = !current.endDate || current.endDate === current.workDate || current.endDate < workDate ? workDate : current.endDate;
                      return {
                        ...current,
                        workDate,
                        endDate,
                        excludedDates: current.excludedDates.filter((date) => date >= workDate && date <= endDate),
                      };
                    });
                  }}
                  required
                />
              </label>
              <label className="text-[11px] font-bold text-white/45">
                종료일
                <input
                  className={`${inputClass} mt-1`}
                  type="date"
                  min={form.workDate}
                  value={form.endDate}
                  onChange={(event) => {
                    const endDate = event.target.value < form.workDate ? form.workDate : event.target.value;
                    setForm((current) => ({
                      ...current,
                      endDate,
                      excludedDates: current.excludedDates.filter((date) => date >= current.workDate && date <= endDate),
                    }));
                  }}
                  required
                />
              </label>
            </div>
            <p className="text-sm font-bold text-[#86EFAC]">{periodText(form.workDate, form.endDate, form.excludedDates)}</p>
            <div className="flex gap-2">
              <input className={inputClass} type="date" min={form.workDate} max={form.endDate} value={excludeDraft} onChange={(event) => setExcludeDraft(event.target.value)} aria-label="시공 제외일" />
              <button
                type="button"
                className="shrink-0 rounded-xl border border-white/15 px-3 text-xs font-black"
                onClick={() => {
                  if (!excludeDraft || excludeDraft < form.workDate || excludeDraft > form.endDate) {
                    setMessage('시공 제외일은 시작일과 종료일 사이로 선택하세요.');
                    return;
                  }
                  setForm((current) => ({
                    ...current,
                    excludedDates: current.excludedDates.includes(excludeDraft) ? current.excludedDates : [...current.excludedDates, excludeDraft].sort(),
                  }));
                  setExcludeDraft('');
                  setMessage('');
                }}
              >
                제외일 추가
              </button>
            </div>
            {form.excludedDates.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {form.excludedDates.map((date) => (
                  <button key={date} type="button" className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold" onClick={() => setForm((current) => ({ ...current, excludedDates: current.excludedDates.filter((item) => item !== date) }))}>
                    {date} 제외 해제
                  </button>
                ))}
              </div>
            )}
          </fieldset>
          <StartTimeField value={form.startTime} onChange={(startTime) => update('startTime', startTime)} />
          <label className="block space-y-1 text-xs font-bold text-white/55">
            3. 현장명
            <input className={inputClass} value={form.siteName} onChange={(event) => update('siteName', event.target.value)} required />
          </label>
          <label className="block space-y-1 text-xs font-bold text-white/55">
            4. 업체명 또는 담당자명
            <input className={inputClass} value={form.clientName} maxLength={80} onChange={(event) => update('clientName', event.target.value)} />
          </label>
          <label className="block space-y-1 text-xs font-bold text-white/55">
            5. 연락처
            <input ref={phoneRef} className={inputClass} inputMode="tel" autoComplete="tel" value={form.contactPhone} maxLength={20} onChange={editPhone} placeholder="010-0000-0000" />
          </label>
          <div className="space-y-1.5 lg:col-span-2">
            <p className="text-xs font-bold text-white/55">6. 현장 위치</p>
            <LocationFields
              address={form.addressDetail}
              detail={form.locationNote}
              latitude={form.latitude}
              longitude={form.longitude}
              accuracy={form.locationAccuracyM}
              mapUrl={form.naverMapUrl}
              siteName={form.siteName}
              onAddress={(addressDetail) => setForm((current) => ({ ...current, addressDetail, region: extractSiGunGu(addressDetail) ?? '' }))}
              onDetail={(locationNote) => update('locationNote', locationNote)}
              onConfirm={(fix) => setForm((current) => ({ ...current, latitude: fix.latitude, longitude: fix.longitude, locationAccuracyM: fix.accuracy }))}
              onClear={() => setForm((current) => ({ ...current, latitude: null, longitude: null, locationAccuracyM: null }))}
              onMapUrl={(naverMapUrl) => update('naverMapUrl', naverMapUrl)}
              onPasteMap={() => void pasteMapLink()}
            />
          </div>
          <fieldset className="space-y-1.5 lg:col-span-2">
            <legend className="text-xs font-bold text-white/55">7. 시공 항목</legend>
            <div className="grid grid-cols-2 gap-2">
              {LEGACY_SITE_ITEMS.filter((item) => form.workItems.includes(item.id)).map((item) => (
                <button key={item.id} type="button" aria-pressed="true" className="rounded-xl border-2 border-[#22C55E] bg-[#22C55E]/10 px-3 py-2.5 text-left text-sm font-bold" onClick={() => toggleWorkItem(item.id)}>
                  {item.label}
                </button>
              ))}
              {SITE_ITEMS.map((item) => {
                const selected = form.workItems.includes(item.id);
                return (
                  <button key={item.id} type="button" aria-pressed={selected} className={`rounded-xl border-2 px-3 py-2.5 text-left text-sm font-bold ${selected ? 'border-[#22C55E] bg-[#22C55E]/10 text-white' : 'border-white/10 text-white/80'}`} onClick={() => toggleWorkItem(item.id)}>
                    {item.label}
                  </button>
                );
              })}
            </div>
            {form.workItems.includes('other') && (
              <input className={inputClass} value={form.methodDetail} maxLength={80} onChange={(event) => update('methodDetail', event.target.value)} placeholder="기타 항목 직접 입력" aria-label="기타 항목" />
            )}
          </fieldset>
          <label className="block space-y-1 text-xs font-bold text-white/55 lg:col-span-2">
            8. 현장 특이사항
            <textarea className={`${inputClass} min-h-20`} value={form.internalMemo} onChange={(event) => update('internalMemo', event.target.value)} placeholder="현장 전달사항, 작업 시 유의사항" />
          </label>
          <label className="flex items-start gap-2 text-sm leading-snug text-white/75 lg:col-span-2">
            <input type="checkbox" checked={form.isPublic} onChange={(event) => update('isPublic', event.target.checked)} className="mt-0.5" />
            <span>홈페이지에 시공 기간과 시·군·구만 공개</span>
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] lg:col-span-2">
            {editingId ? '수정 저장' : '현장 저장'}
          </button>
        </form>
      )}

      {mode === 'photos' && <PhotoBoard jobs={jobs} loading={loading} initialJobId={photoJobId} />}

      {mode !== 'today' && mode !== 'photos' && mode !== 'jobs' && (
        <>
          <SectionTitle
            title={mode === 'completed' ? '완료 현장' : mode === 'schedule' ? '시공 일정' : '등록된 현장'}
            count={visibleJobs.length}
          />
          <JobList jobs={visibleJobs} loading={loading} onEdit={startEdit} onDelete={remove} onPhotos={openPhotos} onMove={moveOrder} onComplete={completeJob} showPrivate weatherByKey={weatherByKey} />
        </>
      )}
    </div>
  );
}

function MapActions({ name, address, mapUrl, latitude, longitude }: { name: string; address: string; mapUrl: string; latitude?: number | null; longitude?: number | null }) {
  const query = [name, address].filter(Boolean).join(' ');
  if (!query && !mapUrl && (latitude == null || longitude == null)) return null;
  const openUrl = mapUrl || (query ? naverMapOpenUrl(query) : '');
  const directionsUrl = latitude != null && longitude != null
    ? naverDirectionsUrl(query || name || '현장', String(longitude), String(latitude))
    : naverDirectionsUrl(query || name);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {openUrl && <a href={openUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">지도 열기</a>}
      {directionsUrl && <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">길찾기</a>}
    </div>
  );
}

function SectionTitle({ title, count }: { title: string; count: number }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-black">{title}</h2>
      <span className="text-xs font-bold text-white/40">{count}건</span>
    </div>
  );
}

function JobList({
  jobs,
  loading,
  onEdit,
  onDelete,
  onPhotos,
  onMove,
  onComplete,
  showPrivate = false,
  weatherByKey = {},
}: {
  jobs: FieldJob[];
  loading: boolean;
  onEdit: (job: FieldJob) => void;
  onDelete: (job: FieldJob) => void;
  onPhotos?: (job: FieldJob) => void;
  onMove?: (job: FieldJob, direction: 'up' | 'down') => void;
  onComplete?: (job: FieldJob) => void;
  showPrivate?: boolean;
  weatherByKey?: Record<string, AdminWeatherPoint>;
}) {
  if (loading) return <p className="text-sm text-white/40">불러오는 중...</p>;
  if (jobs.length === 0) return <p className="rounded-2xl border border-white/10 px-4 py-6 text-center text-sm text-white/45">등록된 현장이 없습니다.</p>;

  const groups = new Map<string, FieldJob[]>();
  for (const job of [...jobs].sort(compareJobs)) {
    const list = groups.get(job.workDate) ?? [];
    list.push(job);
    groups.set(job.workDate, list);
  }

  return (
    <div className="space-y-4">
      {[...groups.entries()].map(([date, list]) => (
        <div key={date} className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-black">{date}</h3>
            <span className="text-[11px] font-bold text-[#22C55E]">{list.length}개 현장</span>
          </div>
          <ul className="space-y-3">
            {list.map((job, index) => {
        const status = SCHEDULE_STATUS_META[job.status];
        const overlap = findTimeOverlaps(list, job);
        return (
          <li key={job.id} className="rounded-2xl border border-white/10 bg-[#020617] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-white/40">{job.workDate === (job.endDate || job.workDate) ? job.workDate : `${job.workDate} ~ ${job.endDate}`}</p>
                <p className="mt-1 font-black">{job.siteName}</p>
                <p className="text-sm text-white/70">{job.region}</p>
                <p className="text-[11px] text-white/45">{periodText(job.workDate, job.endDate || job.workDate, job.excludedDates ?? [])}{job.startTime ? ` · 시작 ${job.startTime}` : ' · 시작 시간 미정'}</p>
              </div>
              <span className={`rounded-full px-2 py-1 text-[11px] font-black ${status.badgeClass}`}>{status.label}</span>
            </div>
            <p className="mt-2 text-xs text-white/45">{methodLabel(job)} · {job.isPublic ? '홈페이지 공개' : '비공개'}</p>
            {job.locationNote && <p className="mt-1 text-xs text-white/55">상세 위치 {job.locationNote}</p>}
            {job.latitude != null && job.longitude != null && (
              <p className="mt-1 text-xs text-white/55">위치 확정{job.locationAccuracyM == null ? '' : ` · 오차 ${Math.round(job.locationAccuracyM)}m · ${accuracyGrade(job.locationAccuracyM)}`}</p>
            )}
            {job.clientName && <p className="mt-1 text-xs text-white/60">{job.clientName}</p>}
            {job.contactPhone && <a href={`tel:${job.contactPhone.replace(/[^\d+]/g, '')}`} className="mt-1 inline-block text-sm font-bold text-[#86EFAC]">{job.contactPhone}</a>}
            <p className="mt-2 text-[11px] leading-relaxed text-white/40">
              {job.createdByName ? `등록 ${job.createdByName}` : '등록자 없음'}
              {job.createdAt ? ` · ${koreaStamp(job.createdAt)}` : ''}
              {job.updatedByName ? ` · 수정 ${job.updatedByName} ${koreaStamp(job.updatedAt)}` : ''}
            </p>
            <p className="text-[11px] text-white/35">종료 시간 {job.endTime || '없음'} · 작업 순서 {job.workOrder}차. 등록 화면과 별도로 순서를 바꿀 수 있습니다.</p>
            {overlap[0] && <p className="mt-2 text-[11px] leading-relaxed text-[#FDE68A]">{overlap[0]}</p>}
            {showPrivate && (
              <div className="mt-3 space-y-1 text-xs leading-relaxed text-white/55">
                {job.addressDetail && <p>상세 주소: {job.addressDetail}</p>}
                {job.naverMapUrl && <p className="truncate">지도: {job.naverMapUrl}</p>}
                {job.internalMemo && <p>메모: {job.internalMemo}</p>}
              </div>
            )}
            <JobWeather point={weatherByKey[`${job.workDate}|${job.region.trim()}`]} />
            <MapActions name={job.siteName} address={job.addressDetail} mapUrl={job.naverMapUrl ?? ''} latitude={job.latitude} longitude={job.longitude} />
            <div className="mt-3 flex flex-wrap gap-2">
              {onMove && <button type="button" disabled={index === 0} onClick={() => onMove(job, 'up')} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold disabled:opacity-30">위로</button>}
              {onMove && <button type="button" disabled={index === list.length - 1} onClick={() => onMove(job, 'down')} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold disabled:opacity-30">아래로</button>}
              {onPhotos && <button type="button" onClick={() => onPhotos(job)} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-[#22C55E]">사진</button>}
              {onComplete && job.status !== 'closed' && <button type="button" onClick={() => onComplete(job)} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold">시공 완료</button>}
              <button type="button" onClick={() => onEdit(job)} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold">수정</button>
              <button type="button" onClick={() => onDelete(job)} className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-red-300">삭제</button>
            </div>
          </li>
        );
      })}
          </ul>
        </div>
      ))}
    </div>
  );
}
