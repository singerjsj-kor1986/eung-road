'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SCHEDULE_STATUS_META } from '@/lib/schedule/types';
import { getKoreaTodayKey } from '@/lib/schedule/utils';
import { FieldJob, FieldJobInput, WORK_METHODS } from '@/lib/admin/types';
import { compareJobs, findTimeOverlaps } from '@/lib/admin/scheduleOrder';
import { naverDirectionsUrl, naverMapOpenUrl } from '@/lib/admin/naverMap';
import PlaceSearch from '@/components/admin/PlaceSearch';
import { AdminWeatherPoint, AdminWeatherResponse } from '@/lib/weather/types';
import JobWeather from '@/components/admin/JobWeather';
import { PhotoBoard } from '@/components/admin/PhotoManager';

type Mode = 'today' | 'jobs' | 'schedule' | 'photos' | 'completed';

const EMPTY = (today: string): FieldJobInput => ({
  workDate: today,
  region: '',
  addressDetail: '',
  siteName: '',
  method: 'fusion',
  status: 'scheduled',
  naverMapUrl: '',
  internalMemo: '',
  isPublic: false,
  startTime: '',
  endTime: '',
  workOrder: 1,
});

const inputClass =
  'w-full rounded-xl border border-white/10 bg-[#020617] px-3 py-3 text-sm text-white outline-none focus:border-[#22C55E]';

function methodLabel(id: FieldJob['method']) {
  return WORK_METHODS.find((item) => item.id === id)?.label ?? id;
}

export default function FieldManager({ mode }: { mode: Mode }) {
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
          if (mode === 'jobs') {
            const pendingId = sessionStorage.getItem('field-admin-edit');
            const pending = nextJobs.find((job) => job.id === pendingId);
            if (pending) {
              sessionStorage.removeItem('field-admin-edit');
              setEditingId(pending.id);
              setForm({
                workDate: pending.workDate,
                region: pending.region,
                addressDetail: pending.addressDetail,
                siteName: pending.siteName,
                method: pending.method,
                status: pending.status,
                naverMapUrl: pending.naverMapUrl ?? '',
                internalMemo: pending.internalMemo ?? '',
                isPublic: pending.isPublic,
                startTime: pending.startTime ?? '',
                endTime: pending.endTime ?? '',
                workOrder: pending.workOrder || 1,
              });
            }
          }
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

  const todayJobs = jobs.filter((job) => job.workDate === today).sort(compareJobs);
  const upcomingJobs = jobs
    .filter((job) => job.workDate >= today && job.status !== 'closed')
    .sort(compareJobs);
  const completedJobs = jobs.filter((job) => job.status === 'closed').sort(compareJobs);

  const visibleJobs =
    mode === 'today' ? todayJobs : mode === 'completed' ? completedJobs : mode === 'schedule' ? upcomingJobs : jobs;

  const overlapWarnings = findTimeOverlaps(jobs, {
    id: editingId,
    siteName: form.siteName || '이 현장',
    workDate: form.workDate,
    startTime: form.startTime || null,
    endTime: form.endTime || null,
    workOrder: form.workOrder,
  });

  const update = (key: keyof FieldJobInput, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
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
    if (mode !== 'jobs') {
      sessionStorage.setItem('field-admin-edit', job.id);
      router.push('/admin/jobs');
      return;
    }
    setEditingId(job.id);
    setForm({
      workDate: job.workDate,
      region: job.region,
      addressDetail: job.addressDetail,
      siteName: job.siteName,
      method: job.method,
      status: job.status,
      naverMapUrl: job.naverMapUrl ?? '',
      internalMemo: job.internalMemo ?? '',
      isPublic: job.isPublic,
      startTime: job.startTime ?? '',
      endTime: job.endTime ?? '',
      workOrder: job.workOrder || 1,
    });
    setMessage('');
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
    setEditingId(null);
    setForm(EMPTY(today));
    const warnings = Array.isArray(data.warnings) ? data.warnings.filter(Boolean).join(' ') : '';
    setMessage(`저장했습니다. 홈페이지에는 공개 현장의 날짜, 시·군·구, 상태만 전달됩니다.${warnings ? ` ${warnings}` : ''}`);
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
      body: JSON.stringify({
        workDate: job.workDate,
        region: job.region,
        addressDetail: job.addressDetail,
        siteName: job.siteName,
        method: job.method,
        status: 'closed',
        naverMapUrl: job.naverMapUrl ?? '',
        internalMemo: job.internalMemo ?? '',
        isPublic: job.isPublic,
        startTime: job.startTime ?? '',
        endTime: job.endTime ?? '',
        workOrder: job.workOrder,
      }),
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
          className="space-y-3 rounded-3xl border border-white/10 bg-[#020617] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <PlaceSearch />
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black">{editingId ? '현장 수정' : '현장 등록'}</h2>
            {editingId && (
              <button
                type="button"
                className="text-xs font-bold text-white/50"
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY(today));
                }}
              >
                새로 등록
              </button>
            )}
          </div>
          <label className="block text-xs font-bold text-white/50">
            시공 날짜
            <input
              className={`${inputClass} mt-1`}
              type="date"
              value={form.workDate}
              onChange={(event) => {
                const workDate = event.target.value;
                const nextOrder = editingId ? form.workOrder : jobs.filter((job) => job.workDate === workDate && job.id !== editingId).length + 1;
                setForm((current) => ({ ...current, workDate, workOrder: nextOrder }));
              }}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-white/50">
              시작 시간 <span className="text-white/30">선택</span>
              <input className={`${inputClass} mt-1`} type="time" value={form.startTime} onChange={(event) => update('startTime', event.target.value)} />
            </label>
            <label className="block text-xs font-bold text-white/50">
              종료 시간 <span className="text-white/30">선택</span>
              <input className={`${inputClass} mt-1`} type="time" value={form.endTime} onChange={(event) => update('endTime', event.target.value)} />
            </label>
          </div>
          <p className="text-[11px] leading-relaxed text-white/40">시간은 한국 표준시입니다. 비워 두면 시간 없이 등록됩니다.</p>
          {overlapWarnings.length > 0 && (
            <p className="rounded-xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-3 py-2 text-xs leading-relaxed text-[#FDE68A]">
              {overlapWarnings[0]}
            </p>
          )}
          <label className="block text-xs font-bold text-white/50">
            작업 순서
            <input
              className={`${inputClass} mt-1`}
              type="number"
              min={1}
              max={30}
              value={form.workOrder}
              onChange={(event) => setForm((current) => ({ ...current, workOrder: Number(event.target.value) || 0 }))}
            />
          </label>
          <p className="text-[11px] leading-relaxed text-white/40">같은 날짜에 다른 지역 현장을 추가할 수 있습니다. 1차가 첫 작업입니다.</p>
          <label className="block text-xs font-bold text-white/50">
            시공 지역 (시·군·구)
            <input className={`${inputClass} mt-1`} value={form.region} onChange={(event) => update('region', event.target.value)} placeholder="경기도 용인시 기흥구" required />
          </label>
          <label className="block text-xs font-bold text-white/50">
            상세 주소 <span className="text-[#FACC15]">관리자 전용</span>
            <input className={`${inputClass} mt-1`} value={form.addressDetail} onChange={(event) => update('addressDetail', event.target.value)} placeholder="동, 도로명, 상세 위치" />
          </label>
          <label className="block text-xs font-bold text-white/50">
            현장명 <span className="text-[#FACC15]">관리자 전용</span>
            <input className={`${inputClass} mt-1`} value={form.siteName} onChange={(event) => update('siteName', event.target.value)} required />
          </label>
          <label className="block text-xs font-bold text-white/50">
            시공 공법
            <select className={`${inputClass} mt-1`} value={form.method} onChange={(event) => update('method', event.target.value)}>
              {WORK_METHODS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-bold text-white/50">
            일정 상태
            <select className={`${inputClass} mt-1`} value={form.status} onChange={(event) => update('status', event.target.value)}>
              {(['available', 'scheduled', 'coordinating', 'closed'] as const).map((status) => (
                <option key={status} value={status}>{SCHEDULE_STATUS_META[status].label}</option>
              ))}
            </select>
          </label>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-bold text-white/50">
              <span>네이버 지도 링크 <span className="text-[#FACC15]">관리자 전용</span></span>
              <button type="button" onClick={() => void pasteMapLink()} className="text-[#22C55E]">붙여넣기</button>
            </div>
            <input className={inputClass} value={form.naverMapUrl} onChange={(event) => update('naverMapUrl', event.target.value)} placeholder="https://map.naver.com/..." />
            <MapActions name={form.siteName} address={form.addressDetail} mapUrl={form.naverMapUrl} />
          </div>
          <label className="block text-xs font-bold text-white/50">
            내부 메모 <span className="text-[#FACC15]">관리자 전용</span>
            <textarea className={`${inputClass} mt-1 min-h-24`} value={form.internalMemo} onChange={(event) => update('internalMemo', event.target.value)} />
          </label>
          <label className="flex items-start gap-2 text-sm leading-relaxed text-white/75">
            <input type="checkbox" checked={form.isPublic} onChange={(event) => update('isPublic', event.target.checked)} className="mt-1" />
            <span>홈페이지에 공개. 공개해도 날짜, 시·군·구, 상태만 나가며 주소, 현장명, 메모, 지도 링크, 사진, 작업 시간과 순서는 포함되지 않습니다.</span>
          </label>
          <button type="submit" className="w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617]">
            {editingId ? '수정 저장' : '현장 저장'}
          </button>
        </form>
      )}

      {mode === 'photos' && <PhotoBoard jobs={jobs} loading={loading} initialJobId={photoJobId} />}

      {mode !== 'today' && mode !== 'photos' && (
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

function MapActions({ name, address, mapUrl }: { name: string; address: string; mapUrl: string }) {
  const query = [name, address].filter(Boolean).join(' ');
  if (!query && !mapUrl) return null;
  const openUrl = mapUrl || naverMapOpenUrl(query);
  const directionsUrl = naverDirectionsUrl(query || name);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <a href={openUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">
        지도 열기
      </a>
      <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">
        길찾기
      </a>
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
                <p className="text-xs font-bold text-white/40">{job.workOrder}차{job.startTime && job.endTime ? ` · ${job.startTime}–${job.endTime}` : ' · 시간 미정'}</p>
                <p className="mt-1 font-black">{job.siteName}</p>
                <p className="text-sm text-white/70">{job.region}</p>
              </div>
              <span className={`rounded-full px-2 py-1 text-[11px] font-black ${status.badgeClass}`}>{status.label}</span>
            </div>
            <p className="mt-2 text-xs text-white/45">{methodLabel(job.method)} · {job.isPublic ? '홈페이지 공개' : '비공개'}</p>
            {overlap[0] && <p className="mt-2 text-[11px] leading-relaxed text-[#FDE68A]">{overlap[0]}</p>}
            {showPrivate && (
              <div className="mt-3 space-y-1 text-xs leading-relaxed text-white/55">
                {job.addressDetail && <p>상세 주소: {job.addressDetail}</p>}
                {job.naverMapUrl && <p className="truncate">지도: {job.naverMapUrl}</p>}
                {job.internalMemo && <p>메모: {job.internalMemo}</p>}
              </div>
            )}
            <JobWeather point={weatherByKey[`${job.workDate}|${job.region.trim()}`]} />
            <MapActions name={job.siteName} address={job.addressDetail} mapUrl={job.naverMapUrl ?? ''} />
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
