'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { JobPhotoPanel } from '@/components/admin/PhotoManager';
import {
  FieldJob,
  PERFORMANCE_READY,
  PerformanceRecord,
  PerformanceSummary,
  WORK_METHODS,
  WorkMethod,
} from '@/lib/admin/types';

interface LineDraft {
  key: string;
  method: WorkMethod;
  workItem: string;
  color: string;
  widthMm: string;
  lengthM: string;
  areaM2: string;
  placeCount: string;
}

const FIELD = 'w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-base';
const WORK_ITEMS = ['차선', '횡단보도', '정지선', '문자', '화살표', '미끄럼방지', '시설물'];
const COLORS = ['흰색', '황색', '청색', '적색', '녹색'];

function todayKorea(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function methodLabel(id: FieldJob['method']) {
  return WORK_METHODS.find((item) => item.id === id)?.label ?? id;
}

function blankLine(method: WorkMethod): LineDraft {
  return { key: crypto.randomUUID(), method, workItem: '', color: '', widthMm: '', lengthM: '', areaM2: '', placeCount: '' };
}

function linesFromRecord(record: PerformanceRecord | null, method: WorkMethod): LineDraft[] {
  if (!record || record.lines.length === 0) return [blankLine(method)];
  return record.lines.map((line) => ({
    key: line.id,
    method: line.method,
    workItem: line.workItem,
    color: line.color,
    widthMm: line.widthMm === null ? '' : String(line.widthMm),
    lengthM: line.lengthM === null ? '' : String(line.lengthM),
    areaM2: line.areaM2 === null ? '' : String(line.areaM2),
    placeCount: line.placeCount === null ? '' : String(line.placeCount),
  }));
}

export default function PerformanceManager() {
  const router = useRouter();
  const [date, setDate] = useState(todayKorea);
  const [jobs, setJobs] = useState<FieldJob[]>([]);
  const [summaries, setSummaries] = useState<PerformanceSummary[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [record, setRecord] = useState<PerformanceRecord | null>(null);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const selected = jobs.find((job) => job.id === selectedId) ?? null;

  const loadDay = async (workDate: string, jobId = '') => {
    setLoading(true);
    setError('');
    const response = await fetch(`/api/admin/performance?date=${workDate}`);
    const data = await response.json();
    setLoading(false);
    if (!response.ok) {
      setError(data.error ?? '시공 실적을 불러오지 못했습니다.');
      return;
    }
    const nextJobs = (data.jobs ?? []) as FieldJob[];
    setJobs(nextJobs);
    setSummaries((data.summaries ?? []) as PerformanceSummary[]);
    setReady(data.ready !== false);
    const nextId = nextJobs.some((job) => job.id === jobId) ? jobId : '';
    setSelectedId(nextId);
    if (!nextId) {
      setRecord(null);
      setLines([]);
      setNote('');
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialDate = params.get('date') || todayKorea();
    const initialJob = params.get('job') || '';
    setDate(initialDate);
    void loadDay(initialDate, initialJob);
  }, []);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    fetch(`/api/admin/performance?jobId=${selected.id}`)
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setError(data.error ?? '시공 실적을 불러오지 못했습니다.');
          return;
        }
        const next = (data.record ?? null) as PerformanceRecord | null;
        setReady(data.ready !== false);
        setRecord(next);
        setLines(linesFromRecord(next, selected.method));
        setNote(next?.note ?? '');
      })
      .catch(() => {
        if (active) setError('시공 실적을 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [selected]);

  const chooseDate = (value: string) => {
    setDate(value);
    setNotice('');
    router.replace(`/admin/performance?date=${value}`);
    void loadDay(value);
  };

  const chooseJob = (job: FieldJob) => {
    setSelectedId(job.id);
    setNotice('');
    setError('');
    router.replace(`/admin/performance?date=${date}&job=${job.id}`);
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  };

  const fillArea = (line: LineDraft) => {
    const width = Number(line.widthMm);
    const length = Number(line.lengthM);
    if (!(width > 0) || !(length > 0)) {
      setError('면적을 계산하려면 폭(mm)과 길이(m)를 입력하세요.');
      return;
    }
    setError('');
    updateLine(line.key, { areaM2: ((width / 1000) * length).toFixed(2) });
  };

  const save = async (action: 'draft' | 'revise' | 'complete') => {
    if (!selected) return;
    setPending(true);
    setError('');
    setNotice('');
    const response = await fetch('/api/admin/performance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobId: selected.id,
        action,
        note,
        lines: lines.map((line) => ({
          method: line.method,
          workItem: line.workItem,
          color: line.color,
          widthMm: line.widthMm,
          lengthM: line.lengthM,
          areaM2: line.areaM2,
          placeCount: line.placeCount,
        })),
      }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '시공 실적을 저장하지 못했습니다.');
      return;
    }
    const next = data.record as PerformanceRecord;
    setRecord(next);
    setLines(linesFromRecord(next, selected.method));
    setNote(next.note);
    setReady(true);
    setSummaries((current) => {
      const summary = { jobId: next.jobId, status: next.status, lineCount: next.lines.length, updatedAt: next.updatedAt };
      return [...current.filter((item) => item.jobId !== next.jobId), summary];
    });
    setNotice(action === 'complete'
      ? '시공 완료로 저장했습니다. 현장 등록 정보와 기존 완료 목록은 바꾸지 않았습니다.'
      : action === 'revise'
        ? '실적을 수정했습니다. 완료 상태는 유지됩니다.'
        : '임시저장했습니다. 아직 시공 완료는 아닙니다.');
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void save(record?.status === 'completed' ? 'revise' : 'draft');
  };

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-white/10 bg-[#020617] p-4">
        <p className="text-[10px] font-black tracking-[0.28em] text-[#22C55E]">OUTPUT</p>
        <h2 className="mt-1 text-lg font-black">시공 실적</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/55">
          등록된 현장을 고른 뒤 실제 물량과 사진을 남깁니다. 현장 정보와 기존 완료 기록은 여기서 바뀌지 않습니다.
        </p>
        <label className="mt-4 block text-xs font-bold text-white/55">
          시공일
          <input className={`${FIELD} mt-1`} type="date" value={date} onChange={(event) => chooseDate(event.target.value)} />
        </label>
      </section>

      {!ready && (
        <p className="rounded-2xl border border-[#FACC15]/30 bg-[#FACC15]/10 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">
          {PERFORMANCE_READY} 사진은 기존 메뉴와 이 화면에서 계속 볼 수 있습니다.
        </p>
      )}
      {error && <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">{error}</p>}
      {notice && <p className="rounded-2xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-4 py-3 text-sm leading-relaxed text-[#86EFAC]">{notice}</p>}

      <section className="space-y-2">
        <h3 className="text-sm font-black">이 날짜의 현장 {loading ? '' : jobs.length}</h3>
        {loading && <p className="text-sm text-white/40">불러오는 중...</p>}
        {!loading && jobs.length === 0 && (
          <p className="rounded-2xl border border-white/10 px-4 py-5 text-sm leading-relaxed text-white/55">
            이 날짜에 등록된 현장이 없습니다. <Link href="/admin/jobs" className="font-bold text-[#86EFAC]">현장 등록</Link>에서 먼저 등록하세요.
          </p>
        )}
        {jobs.map((job) => {
          const summary = summaries.find((item) => item.jobId === job.id);
          const active = job.id === selectedId;
          const label = summary?.status === 'completed' ? '시공 완료' : summary?.status === 'draft' ? '임시저장' : '실적 없음';
          return (
            <button
              key={job.id}
              type="button"
              onClick={() => chooseJob(job)}
              className={`flex w-full items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-left ${active ? 'border-[#22C55E] bg-[#22C55E]/10' : 'border-white/10 bg-[#020617]'}`}
            >
              <span>
                <span className="block text-xs font-bold text-white/40">{job.workOrder}번째 · {job.region}</span>
                <span className="mt-1 block font-black">{job.siteName}</span>
                <span className="mt-1 block text-xs text-white/50">{methodLabel(job.method)}{job.addressDetail ? ` · ${job.addressDetail}` : ''}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-black ${summary?.status === 'completed' ? 'bg-[#22C55E] text-[#020617]' : 'bg-white/10 text-white/70'}`}>
                {label}
              </span>
            </button>
          );
        })}
      </section>

      {selected && (
        <form className="space-y-3 rounded-3xl border border-white/10 bg-[#020617] p-4" onSubmit={onSubmit}>
          <div>
            <p className="text-xs font-bold text-white/40">{selected.workDate} · {selected.workOrder}번째</p>
            <h3 className="text-lg font-black">{selected.siteName}</h3>
            <p className="text-sm text-white/60">{record?.status === 'completed' ? '시공 완료된 실적입니다. 물량을 고쳐도 완료 표시는 유지됩니다.' : '임시저장과 시공 완료는 별도로 처리됩니다.'}</p>
          </div>

          {lines.map((line, index) => (
            <fieldset key={line.key} className="space-y-2 rounded-2xl border border-white/10 p-3">
              <legend className="px-1 text-xs font-black text-white/50">물량 {index + 1}</legend>
              <label className="block text-[11px] font-bold text-white/45">
                공법
                <select className={`${FIELD} mt-1`} value={line.method} onChange={(event) => updateLine(line.key, { method: event.target.value as WorkMethod })}>
                  {WORK_METHODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
              <label className="block text-[11px] font-bold text-white/45">
                작업 항목
                <input className={`${FIELD} mt-1`} list="performance-work-items" value={line.workItem} maxLength={80} onChange={(event) => updateLine(line.key, { workItem: event.target.value })} placeholder="예: 차선" />
              </label>
              <label className="block text-[11px] font-bold text-white/45">
                색상
                <input className={`${FIELD} mt-1`} list="performance-colors" value={line.color} maxLength={40} onChange={(event) => updateLine(line.key, { color: event.target.value })} placeholder="예: 황색" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11px] font-bold text-white/45">
                  폭(mm)
                  <input className={`${FIELD} mt-1`} inputMode="decimal" value={line.widthMm} onChange={(event) => updateLine(line.key, { widthMm: event.target.value })} />
                </label>
                <label className="text-[11px] font-bold text-white/45">
                  길이(m)
                  <input className={`${FIELD} mt-1`} inputMode="decimal" value={line.lengthM} onChange={(event) => updateLine(line.key, { lengthM: event.target.value })} />
                </label>
                <label className="text-[11px] font-bold text-white/45">
                  면적(㎡)
                  <input className={`${FIELD} mt-1`} inputMode="decimal" value={line.areaM2} onChange={(event) => updateLine(line.key, { areaM2: event.target.value })} />
                </label>
                <label className="text-[11px] font-bold text-white/45">
                  개소
                  <input className={`${FIELD} mt-1`} inputMode="numeric" value={line.placeCount} onChange={(event) => updateLine(line.key, { placeCount: event.target.value })} />
                </label>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => fillArea(line)} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold">폭×길이로 면적</button>
                {lines.length > 1 && (
                  <button type="button" onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-red-300">이 줄 삭제</button>
                )}
              </div>
            </fieldset>
          ))}
          <datalist id="performance-work-items">
            {WORK_ITEMS.map((item) => <option key={item} value={item} />)}
          </datalist>
          <datalist id="performance-colors">
            {COLORS.map((item) => <option key={item} value={item} />)}
          </datalist>
          <button type="button" onClick={() => setLines((current) => [...current, blankLine(selected.method)])} className="w-full rounded-xl border border-dashed border-white/20 py-3 text-sm font-black">
            물량 줄 추가
          </button>
          <label className="block text-[11px] font-bold text-white/45">
            실적 메모
            <textarea className={`${FIELD} mt-1 min-h-20`} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="grid gap-2">
            {record?.status === 'completed' ? (
              <button type="submit" disabled={pending} className="rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-50">
                {pending ? '저장 중...' : '실적 수정 저장'}
              </button>
            ) : (
              <>
                <button type="submit" disabled={pending} className="rounded-xl border border-white/15 py-3 text-sm font-black disabled:opacity-50">
                  {pending ? '저장 중...' : '임시저장'}
                </button>
                <button type="button" disabled={pending} onClick={() => void save('complete')} className="rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-50">
                  시공 완료
                </button>
              </>
            )}
          </div>
        </form>
      )}
      {selected && (
        <section className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <h3 className="text-base font-black">시공 사진</h3>
          <p className="mt-1 text-xs leading-relaxed text-white/45">시공 전·중·후를 구분해 올립니다. 이 현장의 기존 사진도 함께 보입니다.</p>
          <JobPhotoPanel jobId={selected.id} />
        </section>
      )}
    </div>
  );
}
