'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { displayWorkflow, formatWon, lineAmount, summarize, VatMode, WORKFLOW_LABEL, WorkflowStatus } from '@/lib/admin/billingMath';
import { currentMonthRange, oneYearEnd, recentRange } from '@/lib/admin/jobPeriod';
import { getKoreaTodayKey } from '@/lib/schedule/utils';
import { PHOTO_PHASES } from '@/lib/admin/types';

interface Totals {
  settlement: number;
  invoice: number;
  paid: number;
  outstanding: number;
  unbilled: number;
  billedOutstanding: number;
  overpaid: number;
  uncollected: number;
}

interface BillingJob {
  jobId: string;
  siteName: string;
  clientName: string;
  region: string;
  completedOn: string;
  status: WorkflowStatus;
  invoiceAmount: number;
  paid: number;
  outstanding: number;
  overpaid: number;
  overdue: boolean;
  unbilled: number;
  billedOutstanding: number;
  settlementTotal: number;
  dueOn: string;
}

interface LineDraft {
  workItem: string;
  spec: string;
  unit: string;
  quantity: string;
  unitPrice: string;
}

interface DetailPhoto {
  id: string;
  phase: string;
  capturedAt: string | null;
  uploadedAt: string;
  originalName: string;
}

const EMPTY_TOTALS: Totals = { settlement: 0, invoice: 0, paid: 0, outstanding: 0, unbilled: 0, billedOutstanding: 0, overpaid: 0, uncollected: 0 };
const inputClass = 'min-w-0 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-xs text-[#172B42]';

function Icon({ name }: { name: 'detail' | 'sheet' | 'settle' | 'pay' }) {
  const path = {
    detail: 'M4 6h10M4 9h10M4 12h6',
    sheet: 'M4 3h8v10H4zM6 6h4M6 8h4',
    settle: 'M3 12l4-8h2l4 8M5 9h6',
    pay: 'M3 5h10v6H3zM3 7h10',
  }[name];
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3 shrink-0">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function BillingDesk({
  from,
  to,
  query,
  status,
  late,
  page,
  view,
  jobId,
  canDelete = false,
}: {
  from: string;
  to: string;
  query: string;
  status: string;
  late: boolean;
  page: number;
  view: string;
  jobId: string;
  canDelete?: boolean;
}) {
  const router = useRouter();
  const today = useMemo(() => getKoreaTodayKey(), []);
  const [panel, setPanel] = useState<'period' | 'filter' | null>(null);
  const [keyword, setKeyword] = useState(query);
  const [rangeFrom, setRangeFrom] = useState(from);
  const [rangeTo, setRangeTo] = useState(to);
  const [jobs, setJobs] = useState<BillingJob[]>([]);
  const [filteredTotals, setFilteredTotals] = useState<Totals>(EMPTY_TOTALS);
  const [allTotals, setAllTotals] = useState<Totals>(EMPTY_TOTALS);
  const [pages, setPages] = useState(1);
  const [storageReady, setStorageReady] = useState(true);
  const [message, setMessage] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const replaceQuery = (next: { from?: string; to?: string; q?: string; status?: string; late?: boolean; page?: number; view?: string; job?: string }) => {
    const params = new URLSearchParams();
    const mergedFrom = next.from ?? from;
    const mergedTo = next.to ?? to;
    const mergedQuery = next.q ?? query;
    const mergedStatus = next.status ?? status;
    const mergedLate = next.late ?? late;
    const mergedPage = next.page ?? page;
    const mergedView = next.view ?? (next.job === '' ? '' : view);
    const mergedJob = next.job ?? jobId;
    if (mergedFrom) params.set('from', mergedFrom);
    if (mergedTo) params.set('to', mergedTo);
    if (mergedQuery) params.set('q', mergedQuery);
    if (mergedStatus) params.set('status', mergedStatus);
    if (mergedLate) params.set('late', '1');
    if (mergedPage > 1) params.set('page', String(mergedPage));
    if (mergedView && mergedJob) {
      params.set('view', mergedView);
      params.set('job', mergedJob);
    }
    router.replace(`/admin/billing${params.size ? `?${params.toString()}` : ''}`);
  };

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (query) params.set('q', query);
    if (status) params.set('status', status);
    if (late) params.set('late', '1');
    params.set('page', String(page));
    fetch(`/api/admin/billing?${params.toString()}`)
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          setMessage(data.error ?? '공사대금을 불러오지 못했습니다.');
          setLoading(false);
          return;
        }
        setJobs(data.jobs ?? []);
        setFilteredTotals(data.filteredTotals ?? EMPTY_TOTALS);
        setAllTotals(data.allTotals ?? EMPTY_TOTALS);
        setPages(data.pages ?? 1);
        setStorageReady(data.storageReady !== false);
        setLoading(false);
      })
      .catch(() => {
        if (active) setMessage('공사대금을 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [from, to, query, status, late, page, view, jobId, refreshKey]);

  const changed = () => setRefreshKey((value) => value + 1);

  const reopen = async (job: BillingJob) => {
    const reason = window.prompt(`${job.siteName} 완료취소를 현장조회로 되돌립니다. 사유를 입력하세요.`);
    if (!reason || reason.trim().length < 2) return;
    const send = (voidSettlement: boolean) => fetch(`/api/admin/jobs/${job.jobId}/lifecycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reopen', reason: reason.trim(), voidSettlement }),
    });
    const response = await send(false);
    const data = await response.json();
    if (!response.ok && String(data.error ?? '').includes('확정 정산')) {
      if (!window.confirm('확정 정산이 있습니다. 정산을 임시 상태로 되돌리고 사유를 남긴 뒤 현장조회로 복귀할까요?')) {
        setMessage(data.error);
        return;
      }
      const retry = await send(true);
      const retryData = await retry.json();
      if (!retry.ok) {
        setMessage(retryData.error ?? '완료취소하지 못했습니다.');
        return;
      }
    } else if (!response.ok) {
      setMessage(data.error ?? '완료취소하지 못했습니다.');
      return;
    }
    setMessage('완료를 취소해 현장조회로 되돌렸습니다.');
    changed();
  };

  const removeJob = async (job: BillingJob) => {
    const reason = window.prompt(`${job.siteName} 현장을 대금 목록에서 제외합니다. 삭제 사유를 입력하세요.`);
    if (!reason || reason.trim().length < 2) return;
    const siteName = window.prompt('확인을 위해 현장명을 그대로 입력하세요.', job.siteName);
    if (siteName == null) return;
    const send = (voidSettlement: boolean) => fetch(`/api/admin/jobs/${job.jobId}/lifecycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', reason: reason.trim(), siteName: siteName.trim(), voidSettlement }),
    });
    const response = await send(false);
    const data = await response.json();
    if (!response.ok && String(data.error ?? '').includes('확정 정산')) {
      if (!window.confirm('확정 정산이 있습니다. 정산취소 이력을 남기고 목록에서 제외할까요? 사진과 입금 기록은 지우지 않습니다.')) {
        setMessage(data.error);
        return;
      }
      const retry = await send(true);
      const retryData = await retry.json();
      if (!retry.ok) {
        setMessage(retryData.error ?? '삭제하지 못했습니다.');
        return;
      }
    } else if (!response.ok) {
      setMessage(data.error ?? '삭제하지 못했습니다.');
      return;
    }
    setMessage('현장을 목록에서 제외했습니다.');
    changed();
  };

  return (
    <div className="space-y-2">
      <h2 className="text-lg font-black text-[#172B42]">공사대금 관리</h2>
      {!storageReady && <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs leading-relaxed text-[#92400E]">정산과 입금을 저장하려면 supabase/billing.sql 을 실행하세요. 기존 현장은 삭제되지 않습니다.</p>}
      <div className="grid grid-cols-2 gap-1 text-[11px] lg:grid-cols-6">
        {[
          ['총 정산금액', filteredTotals.settlement, false],
          ['총 청구금액', filteredTotals.invoice, false],
          ['총 미청구금액', filteredTotals.unbilled, false],
          ['총 입금액', filteredTotals.paid, false],
          ['청구 후 미수금', filteredTotals.billedOutstanding, false],
          ['총 미회수금액', filteredTotals.uncollected, true],
        ].map(([label, amount, emphasis]) => (
          <div key={String(label)} className={`rounded-xl border px-2 py-1.5 ${emphasis ? 'border-[#15803D] bg-[#F0FDF4]' : 'border-[#E2E8F0] bg-white'}`}>
            <p className="text-[#475569]">{label}</p>
            <p className={`font-black ${emphasis ? 'text-base text-[#15803D]' : ''}`}>{formatWon(Number(amount))}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-[#64748B]">
        현재 검색 조건 집계입니다. 전체 완료 현장은 정산 {formatWon(allTotals.settlement)} · 청구 {formatWon(allTotals.invoice)} · 미청구 {formatWon(allTotals.unbilled)} · 입금 {formatWon(allTotals.paid)} · 청구 후 미수 {formatWon(allTotals.billedOutstanding)} · 미회수 {formatWon(allTotals.uncollected)}
        {filteredTotals.overpaid > 0 ? ` · 현재 조건 초과 입금 ${formatWon(filteredTotals.overpaid)}` : ''}
        {allTotals.overpaid > 0 ? ` · 전체 초과 입금 ${formatWon(allTotals.overpaid)}` : ''}
        . 초과 입금은 다른 현장 미수와 상계하지 않습니다. 수금 완료 현장은 미회수에 포함하지 않습니다.
      </p>
      {message && <p className="text-xs text-[#172B42]">{message}</p>}
      <div className="flex gap-1">
        <button type="button" onClick={() => setPanel(panel === 'period' ? null : 'period')} className="h-8 flex-1 rounded-full border border-[#E2E8F0] bg-white text-[11px] font-bold">{from && to ? `${from.slice(5)}~${to.slice(5)}` : '완료일'}</button>
        <button type="button" onClick={() => setPanel(panel === 'filter' ? null : 'filter')} className="h-8 flex-1 rounded-full border border-[#E2E8F0] bg-white text-[11px] font-bold">{late ? '입금 지연' : status === 'open' ? '관리 중' : status === 'all' || !status ? '전체' : WORKFLOW_LABEL[status as WorkflowStatus]}</button>
      </div>
      {panel === 'period' && (
        <form className="space-y-1 rounded-xl border border-[#E2E8F0] bg-white p-2" onSubmit={(event) => {
          event.preventDefault();
          if (!rangeFrom || !rangeTo || rangeTo < rangeFrom || rangeTo > oneYearEnd(rangeFrom)) {
            setMessage('완료일 조회는 최대 1년이며 종료일은 시작일보다 이전일 수 없습니다.');
            return;
          }
          setMessage('');
          setPanel(null);
          replaceQuery({ from: rangeFrom, to: rangeTo, page: 1 });
        }}>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => replaceQuery({ from: recentRange(today, 7).from, to: recentRange(today, 7).to, page: 1 })}>7일</button>
            <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => replaceQuery({ from: recentRange(today, 30).from, to: recentRange(today, 30).to, page: 1 })}>30일</button>
            <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => replaceQuery({ ...currentMonthRange(today), page: 1 })}>이번 달</button>
            <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => replaceQuery({ from: '', to: '', page: 1 })}>전체</button>
          </div>
          <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
            <input type="date" aria-label="완료 시작일" value={rangeFrom} max={rangeTo || undefined} onChange={(event) => setRangeFrom(event.target.value)} className={inputClass} />
            <input type="date" aria-label="완료 종료일" min={rangeFrom || undefined} max={rangeFrom ? oneYearEnd(rangeFrom) : undefined} value={rangeTo} onChange={(event) => {
              if (rangeFrom && event.target.value && event.target.value < rangeFrom) return;
              setRangeTo(event.target.value);
            }} className={inputClass} />
            <button type="submit" className="rounded-lg bg-[#15803D] px-2 text-[11px] font-black text-white">적용</button>
          </div>
        </form>
      )}
      {panel === 'filter' && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-[#E2E8F0] bg-white p-2">
          <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => { setPanel(null); replaceQuery({ status: 'open', late: false, page: 1 }); }}>관리 중</button>
          <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => { setPanel(null); replaceQuery({ status: 'all', late: false, page: 1 }); }}>전체</button>
          <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => { setPanel(null); replaceQuery({ status: 'collected', late: false, page: 1 }); }}>수금 완료</button>
          {(Object.keys(WORKFLOW_LABEL) as WorkflowStatus[]).map((id) => (
            <button key={id} type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => { setPanel(null); replaceQuery({ status: id, page: 1 }); }}>{WORKFLOW_LABEL[id]}</button>
          ))}
          <button type="button" className="rounded-full border px-2 py-1 text-[11px] font-bold" onClick={() => { setPanel(null); replaceQuery({ late: !late, page: 1 }); }}>{late ? '지연 해제' : '입금 지연'}</button>
        </div>
      )}
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); replaceQuery({ q: keyword.trim(), page: 1 }); }}>
        <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="현장명, 업체명, 지역" aria-label="대금 검색" className="min-w-0 flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm" />
        <button type="submit" className="rounded-xl bg-[#15803D] px-3 text-xs font-black text-white">검색</button>
      </form>
      {loading ? <p className="text-sm text-[#64748B]">불러오는 중...</p> : jobs.length === 0 ? <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-4 text-center text-sm text-[#64748B]">조건에 맞는 완료 현장이 없습니다.</p> : (
        <>
        <div className="admin-scroll hidden rounded-xl border border-[#E2E8F0] bg-white lg:block">
          <table className="admin-table">
            <thead>
              <tr>
                <th>시공완료일</th>
                <th>현장명</th>
                <th className="hidden xl:table-cell">업체명</th>
                <th>정산금액</th>
                <th className="hidden xl:table-cell">청구금액</th>
                <th>미청구금액</th>
                <th>입금액</th>
                <th>청구 후 미수금</th>
                <th className="hidden xl:table-cell">입금 예정일</th>
                <th>상태</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.jobId}>
                  <td>{job.completedOn || '-'}</td>
                  <td className="font-bold">{job.siteName}</td>
                  <td className="hidden xl:table-cell">{job.clientName || '-'}</td>
                  <td>{formatWon(job.settlementTotal)}</td>
                  <td className="hidden xl:table-cell">{formatWon(job.invoiceAmount)}</td>
                  <td>{formatWon(job.unbilled)}</td>
                  <td>{formatWon(job.paid)}{job.overpaid > 0 ? ` 초과 ${formatWon(job.overpaid)}` : ''}</td>
                  <td>{formatWon(job.billedOutstanding)}</td>
                  <td className="hidden xl:table-cell">{job.dueOn || '-'}</td>
                  <td>{displayWorkflow(job.status, job.overdue)}</td>
                  <td>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => setOpenId(openId === job.jobId ? null : job.jobId)} className="rounded border px-1.5 py-1 text-[11px] font-bold">상세</button>
                      <button type="button" onClick={() => replaceQuery({ view: 'sheet', job: job.jobId })} className="rounded border px-1.5 py-1 text-[11px] font-bold">사진대지</button>
                      <button type="button" onClick={() => replaceQuery({ view: 'settle', job: job.jobId })} className="rounded border px-1.5 py-1 text-[11px] font-bold">정산</button>
                      <button type="button" onClick={() => replaceQuery({ view: 'collect', job: job.jobId })} className="rounded border px-1.5 py-1 text-[11px] font-bold">청구·수금</button>
                      <button type="button" onClick={() => void reopen(job)} className="rounded border px-1.5 py-1 text-[11px] font-bold">완료취소</button>
                      {canDelete && <button type="button" onClick={() => void removeJob(job)} className="rounded border border-[#FECACA] px-1.5 py-1 text-[11px] font-bold text-[#B91C1C]">삭제</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="space-y-1.5 lg:hidden">
          {jobs.map((job) => (
            <li key={job.jobId} className="rounded-xl border border-[#E2E8F0] bg-white px-2 py-1.5">
              <p className="truncate text-sm font-black leading-tight">{job.siteName}</p>
              <p className="truncate text-[11px] leading-tight text-[#475569]">{job.clientName || '업체 없음'} · {job.completedOn || '완료일 없음'} · {displayWorkflow(job.status, job.overdue)}</p>
              <p className="text-sm font-black text-[#15803D]">정산 {formatWon(job.settlementTotal)}</p>
              <p className="truncate text-[11px] leading-tight text-[#64748B]">미청구 {formatWon(job.unbilled)} · 입금 {formatWon(job.paid)} · 미수 {formatWon(job.billedOutstanding)}{job.overpaid > 0 ? ` · 초과 ${formatWon(job.overpaid)}` : ''}</p>
              <div className="mt-1 flex flex-nowrap gap-1">
                <button type="button" onClick={() => setOpenId(openId === job.jobId ? null : job.jobId)} className="inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-2 text-[11px] font-bold"><Icon name="detail" />{openId === job.jobId ? '닫기' : '상세'}</button>
                <button type="button" onClick={() => replaceQuery({ view: 'sheet', job: job.jobId })} className="inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-2 text-[11px] font-bold"><Icon name="sheet" />사진대지</button>
                <button type="button" onClick={() => replaceQuery({ view: 'settle', job: job.jobId })} className="inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-2 text-[11px] font-bold"><Icon name="settle" />정산</button>
                <button type="button" onClick={() => replaceQuery({ view: 'collect', job: job.jobId })} className="inline-flex h-8 items-center gap-0.5 whitespace-nowrap rounded-full border border-[#E2E8F0] px-2 text-[11px] font-bold"><Icon name="pay" />청구·수금</button>
                <button type="button" onClick={() => void reopen(job)} className="inline-flex h-8 items-center whitespace-nowrap rounded-full border border-[#E2E8F0] px-2 text-[11px] font-bold">완료취소</button>
                {canDelete && <button type="button" onClick={() => void removeJob(job)} className="inline-flex h-8 items-center whitespace-nowrap rounded-full border border-[#FECACA] px-2 text-[11px] font-bold text-[#B91C1C]">삭제</button>}
              </div>
              {openId === job.jobId && <p className="mt-1 text-[11px] text-[#475569]">{job.region}{job.overdue ? ' · 입금 예정일이 지났습니다.' : ''}{job.overpaid > 0 ? ' · 청구액보다 많이 입금되었습니다.' : ''}</p>}
            </li>
          ))}
        </ul>
        </>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between text-xs font-bold">
          <button type="button" disabled={page <= 1} onClick={() => replaceQuery({ page: page - 1 })} className="disabled:opacity-30">이전</button>
          <span>{page} / {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => replaceQuery({ page: page + 1 })} className="disabled:opacity-30">다음</button>
        </div>
      )}
      {view === 'settle' && jobId && <SettlementView jobId={jobId} onBack={() => replaceQuery({ view: '', job: '' })} onChanged={changed} />}
      {view === 'collect' && jobId && <CollectionView jobId={jobId} today={today} onBack={() => replaceQuery({ view: '', job: '' })} onChanged={changed} />}
      {view === 'sheet' && jobId && <PhotoSheetView jobId={jobId} onBack={() => replaceQuery({ view: '', job: '' })} />}
      {canDelete && <DeletedJobs onRestored={changed} />}
    </div>
  );
}

function DeletedJobs({ onRestored }: { onRestored: () => void }) {
  const [jobs, setJobs] = useState<Array<{ id: string; siteName: string; deleteReason: string | null; deletedAt: string | null }>>([]);
  const [open, setOpen] = useState(false);
  const load = async () => {
    const response = await fetch('/api/admin/jobs?deleted=1');
    const data = await response.json();
    if (response.ok) setJobs(data.jobs ?? []);
  };
  const restore = async (job: { id: string; siteName: string }) => {
    const reason = window.prompt(`${job.siteName} 현장을 복구할 사유를 입력하세요.`);
    if (!reason || reason.trim().length < 2) return;
    const response = await fetch(`/api/admin/jobs/${job.id}/lifecycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore', reason: reason.trim() }),
    });
    const data = await response.json();
    if (!response.ok) return;
    await load();
    onRestored();
    void data;
  };
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-2 text-xs">
      <button type="button" className="font-bold" onClick={() => { setOpen((value) => !value); if (!open) void load(); }}>{open ? '삭제 현장 닫기' : '삭제된 현장'}</button>
      {open && jobs.map((job) => (
        <div key={job.id} className="mt-1 flex items-center justify-between gap-2">
          <span>{job.siteName} · {job.deleteReason || '사유 없음'}</span>
          <button type="button" className="font-bold text-[#15803D]" onClick={() => void restore(job)}>복구</button>
        </div>
      ))}
      {open && jobs.length === 0 && <p className="mt-1 text-[#64748B]">삭제된 현장이 없습니다.</p>}
    </div>
  );
}

function SettlementView({ jobId, onBack, onChanged }: { jobId: string; onBack: () => void; onChanged: () => void }) {
  const [lines, setLines] = useState<LineDraft[]>([{ workItem: '', spec: '', unit: '', quantity: '1', unitPrice: '' }]);
  const [vatMode, setVatMode] = useState<VatMode>('exclusive');
  const [memo, setMemo] = useState('');
  const [jobName, setJobName] = useState('');
  const [message, setMessage] = useState('');
  const amounts = lines.map((line) => lineAmount(Number(line.quantity) || 0, Number(line.unitPrice) || 0));
  const money = summarize(amounts, vatMode);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/billing?job=${jobId}`)
      .then((response) => response.json())
      .then((data) => {
        if (!active || !data.job) return;
        setJobName(data.job.siteName ?? '');
        setVatMode(data.settlement?.vatMode ?? 'exclusive');
        setMemo(data.settlement?.memo ?? '');
        if (data.settlement?.lines?.length) {
          setLines(data.settlement.lines.map((line: { workItem: string; spec: string; unit: string; quantity: number; unitPrice: number }) => ({
            workItem: line.workItem,
            spec: line.spec,
            unit: line.unit,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
          })));
        }
        if (data.storageReady === false) setMessage('supabase/billing.sql 실행 후 저장할 수 있습니다.');
      })
      .catch(() => {
        if (active) setMessage('정산을 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  const save = async (state: 'draft' | 'confirmed') => {
    setMessage('');
    const send = (correctionReason: string) => fetch('/api/admin/billing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'settlement',
        jobId,
        state,
        vatMode,
        memo,
        correctionReason,
        lines: lines.map((line) => ({ ...line, quantity: Number(line.quantity) || 0, unitPrice: Number(line.unitPrice) || 0 })),
      }),
    });
    let response = await send('');
    let data = await response.json();
    if (!response.ok && String(data.error ?? '').includes('정산')) {
      const reason = window.prompt('청구 또는 입금 이후의 정산 변경 사유');
      if (reason && reason.trim().length >= 2) {
        response = await send(reason.trim());
        data = await response.json();
      }
    }
    setMessage(response.ok ? (state === 'confirmed' ? '정산을 확정했습니다.' : '정산을 임시 저장했습니다.') : (data.error ?? '저장하지 못했습니다.'));
    if (response.ok) onChanged();
  };

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-[#F4F6F8] p-3 lg:left-56">
      <button type="button" onClick={onBack} className="text-xs font-bold text-[#15803D]">목록</button>
      <h2 className="text-lg font-black">정산</h2>
      <p className="text-sm font-bold">{jobName}</p>
      <p className="text-[11px] text-[#64748B]">현장 원본은 바꾸지 않습니다. 금액은 수량과 단가로 계산합니다.</p>
      {lines.map((line, index) => (
        <div key={index} className="grid grid-cols-2 gap-1 rounded-xl border border-[#E2E8F0] bg-white p-2">
          <input aria-label="시공 항목" placeholder="시공 항목" value={line.workItem} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, workItem: event.target.value } : item))} className={inputClass} />
          <input aria-label="규격" placeholder="규격" value={line.spec} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, spec: event.target.value } : item))} className={inputClass} />
          <input aria-label="단위" placeholder="단위" value={line.unit} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, unit: event.target.value } : item))} className={inputClass} />
          <input aria-label="수량" placeholder="수량" inputMode="decimal" value={line.quantity} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} className={inputClass} />
          <input aria-label="단가" placeholder="단가" inputMode="numeric" value={line.unitPrice} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, unitPrice: event.target.value } : item))} className={inputClass} />
          <p className="self-center text-xs font-bold">금액 {formatWon(amounts[index] ?? 0)}</p>
          <button type="button" className="text-left text-[11px] font-bold text-[#B91C1C]" onClick={() => setLines(lines.filter((_, itemIndex) => itemIndex !== index))}>항목 삭제</button>
        </div>
      ))}
      <button type="button" className="text-xs font-bold text-[#15803D]" onClick={() => setLines([...lines, { workItem: '', spec: '', unit: '', quantity: '1', unitPrice: '' }])}>항목 추가</button>
      <label className="block text-[11px] font-bold">부가세
        <select value={vatMode} onChange={(event) => setVatMode(event.target.value as VatMode)} className={`${inputClass} mt-1 w-full`}>
          <option value="exclusive">별도 · 공급가에 10%를 더함</option>
          <option value="inclusive">포함 · 입력 금액에 부가세가 포함됨</option>
          <option value="none">없음</option>
        </select>
      </label>
      <p className="text-xs">공급가액 {formatWon(money.supply)} · 부가세 {formatWon(money.vat)} · 합계 {formatWon(money.total)}</p>
      <textarea aria-label="정산 메모" value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="정산 메모" className="min-h-16 w-full rounded-xl border border-[#E2E8F0] p-2 text-sm" />
      {message && <p className="text-xs">{message}</p>}
      <div className="flex gap-1">
        <button type="button" onClick={() => void save('draft')} className="h-9 flex-1 rounded-full border text-xs font-bold">임시 저장</button>
        <button type="button" onClick={() => void save('confirmed')} className="h-9 flex-1 rounded-full bg-[#15803D] text-xs font-black text-white">정산 확정</button>
      </div>
    </div>
  );
}

function CollectionView({ jobId, today, onBack, onChanged }: { jobId: string; today: string; onBack: () => void; onChanged: () => void }) {
  const [jobName, setJobName] = useState('');
  const [amount, setAmount] = useState('');
  const [billedOn, setBilledOn] = useState(today);
  const [dueOn, setDueOn] = useState('');
  const [memo, setMemo] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [paidAmount, setPaidAmount] = useState('');
  const [paidMemo, setPaidMemo] = useState('');
  const [payments, setPayments] = useState<Array<{ id: string; paidOn: string; amount: number; memo: string; cancelledAt?: string | null; cancelReason?: string }>>([]);
  const [summary, setSummary] = useState<BillingJob | null>(null);
  const [message, setMessage] = useState('');
  const [paying, setPaying] = useState(false);
  const paymentRequest = useRef('');

  const load = async () => {
    const response = await fetch(`/api/admin/billing?job=${jobId}`);
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '청구 정보를 불러오지 못했습니다.');
      return;
    }
    setJobName(data.job?.siteName ?? '');
    setSummary(data.summary ?? null);
    setPayments(data.payments ?? []);
    if (data.invoice) {
      setAmount(String(data.invoice.amount));
      setBilledOn(data.invoice.billedOn);
      setDueOn(data.invoice.dueOn ?? '');
      setMemo(data.invoice.memo ?? '');
    }
    if (data.storageReady === false) setMessage('supabase/billing.sql 실행 후 저장할 수 있습니다.');
  };

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/billing?job=${jobId}`)
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        setJobName(data.job?.siteName ?? '');
        setSummary(data.summary ?? null);
        setPayments(data.payments ?? []);
        if (data.invoice) {
          setAmount(String(data.invoice.amount));
          setBilledOn(data.invoice.billedOn);
          setDueOn(data.invoice.dueOn ?? '');
          setMemo(data.invoice.memo ?? '');
        }
      })
      .catch(() => {
        if (active) setMessage('청구 정보를 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  const post = async (body: Record<string, unknown>) => {
    const response = await fetch('/api/admin/billing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, ...body }) });
    const data = await response.json();
    setMessage(response.ok ? '저장했습니다.' : (data.error ?? '저장하지 못했습니다.'));
    if (response.ok) {
      await load();
      onChanged();
    }
  };

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-[#F4F6F8] p-3 lg:left-56">
      <button type="button" onClick={onBack} className="text-xs font-bold text-[#15803D]">목록</button>
      <h2 className="text-lg font-black">청구·수금</h2>
      <p className="text-sm font-bold">{jobName}</p>
      {summary && <p className="text-[11px]">상태 {WORKFLOW_LABEL[summary.status]} · 입금 {formatWon(summary.paid)} · 미수 {formatWon(summary.outstanding)}{summary.overpaid > 0 ? ` · 초과 ${formatWon(summary.overpaid)}` : ''}{summary.overdue ? ' · 입금 예정일 경과' : ''}</p>}
      <form className="space-y-1 rounded-xl border border-[#E2E8F0] bg-white p-2" onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void (async () => {
          const send = (correctionReason: string) => fetch('/api/admin/billing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jobId, action: 'invoice', amount: Number(amount) || 0, billedOn, dueOn, memo, correctionReason }),
          });
          let response = await send('');
          let data = await response.json();
          if (!response.ok && String(data.error ?? '').includes('청구금액')) {
            const reason = window.prompt('청구금액 변경 사유');
            if (reason && reason.trim().length >= 2) {
              response = await send(reason.trim());
              data = await response.json();
            }
          }
          setMessage(response.ok ? '저장했습니다.' : (data.error ?? '저장하지 못했습니다.'));
          if (response.ok) {
            await load();
            onChanged();
          }
        })();
      }}>
        <input aria-label="청구금액" inputMode="numeric" placeholder="청구금액" value={amount} onChange={(event) => setAmount(event.target.value)} className={`${inputClass} w-full`} />
        <input aria-label="청구일" type="date" value={billedOn} onChange={(event) => setBilledOn(event.target.value)} className={`${inputClass} w-full`} />
        <input aria-label="입금 예정일" type="date" min={billedOn || undefined} value={dueOn} onChange={(event) => setDueOn(event.target.value)} className={`${inputClass} w-full`} />
        <input aria-label="청구 메모" placeholder="청구 메모" value={memo} onChange={(event) => setMemo(event.target.value)} className={`${inputClass} w-full`} />
        <button type="submit" className="h-8 rounded-full bg-[#15803D] px-3 text-xs font-black text-white">청구 저장</button>
      </form>
      <form className="space-y-1 rounded-xl border border-[#E2E8F0] bg-white p-2" onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (paying || paymentRequest.current) return;
        paymentRequest.current = crypto.randomUUID();
        setPaying(true);
        void post({ action: 'payment', paidOn, amount: Number(paidAmount) || 0, memo: paidMemo, requestId: paymentRequest.current }).finally(() => {
          paymentRequest.current = '';
          setPaying(false);
        });
      }}>
        <input aria-label="실제 입금일" type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} className={`${inputClass} w-full`} />
        <input aria-label="실제 입금액" inputMode="numeric" placeholder="실제 입금액" value={paidAmount} onChange={(event) => setPaidAmount(event.target.value)} className={`${inputClass} w-full`} />
        <input aria-label="입금 메모" placeholder="입금 메모" value={paidMemo} onChange={(event) => setPaidMemo(event.target.value)} className={`${inputClass} w-full`} />
        <button type="submit" disabled={paying} className="h-8 rounded-full border px-3 text-xs font-bold disabled:opacity-60">{paying ? '처리 중' : '입금 추가'}</button>
      </form>
      <ul className="space-y-1">
        {payments.map((payment) => (
          <li key={payment.id} className="flex items-center justify-between gap-2 text-[11px]">
            <span>{payment.paidOn} · {formatWon(payment.amount)}{payment.memo ? ` · ${payment.memo}` : ''}{payment.cancelledAt ? ` · 취소${payment.cancelReason ? ` (${payment.cancelReason})` : ''}` : ''}</span>
            {payment.cancelledAt ? <span className="font-bold text-[#64748B]">취소됨</span> : <button type="button" className="font-bold text-[#B91C1C]" onClick={() => {
              const reason = window.prompt('입금취소 사유');
              if (!reason || reason.trim().length < 2) return;
              void post({ action: 'delete-payment', paymentId: payment.id, reason: reason.trim() });
            }}>취소</button>}
          </li>
        ))}
        {payments.length === 0 && <li className="text-[11px] text-[#64748B]">입금 기록이 없으면 수금 완료로 바뀌지 않습니다.</li>}
      </ul>
      {message && <p className="text-xs">{message}</p>}
    </div>
  );
}

function PhotoSheetView({ jobId, onBack }: { jobId: string; onBack: () => void }) {
  const [job, setJob] = useState<{ siteName: string; workDate: string; endDate: string; completedOn: string } | null>(null);
  const [photos, setPhotos] = useState<DetailPhoto[]>([]);
  const [items, setItems] = useState<Array<{ photoId: string; caption: string }>>([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/billing?job=${jobId}`)
      .then((response) => response.json())
      .then((data) => {
        if (!active) return;
        setJob(data.job ?? null);
        setPhotos(data.photos ?? []);
        setItems((data.sheet ?? []).map((item: { photoId: string; caption: string }) => ({ photoId: item.photoId, caption: item.caption })));
      })
      .catch(() => {
        if (active) setMessage('사진을 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  const toggle = (photoId: string) => {
    setItems((current) => current.some((item) => item.photoId === photoId)
      ? current.filter((item) => item.photoId !== photoId)
      : [...current, { photoId, caption: '' }]);
  };
  const move = (index: number, direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= items.length) return;
    const copy = [...items];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    setItems(copy);
  };
  const save = async () => {
    const response = await fetch('/api/admin/billing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sheet', jobId, items }),
    });
    const data = await response.json();
    setMessage(response.ok ? '사진대지를 저장했습니다. 원본 사진은 바꾸지 않았습니다.' : (data.error ?? '저장하지 못했습니다.'));
  };
  const selected = items.map((item) => ({ ...item, photo: photos.find((photo) => photo.id === item.photoId) })).filter((item) => item.photo);

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-[#F4F6F8] p-3 lg:left-56">
      <div className="no-print flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className="text-xs font-bold text-[#15803D]">목록</button>
        <button type="button" onClick={() => void save()} className="rounded-full border px-2 py-1 text-[11px] font-bold">대지 저장</button>
        <button type="button" onClick={() => window.print()} className="rounded-full bg-[#15803D] px-2 py-1 text-[11px] font-black text-white">인쇄 · PDF 저장</button>
      </div>
      {message && <p className="no-print text-xs">{message}</p>}
      <div className="no-print space-y-2">
        {PHOTO_PHASES.map((phase) => (
          <div key={phase.id}>
            <p className="text-[11px] font-black">{phase.label}</p>
            {photos.filter((photo) => photo.phase === phase.id).map((photo) => (
              <label key={photo.id} className="mt-1 flex items-center gap-2 text-[11px]">
                <input type="checkbox" checked={items.some((item) => item.photoId === photo.id)} onChange={() => toggle(photo.id)} />
                <span>{photo.capturedAt || '촬영일 없음'} · {photo.originalName || '사진'}</span>
              </label>
            ))}
          </div>
        ))}
        {items.map((item, index) => (
          <div key={item.photoId} className="flex items-center gap-1">
            <button type="button" className="text-[11px] font-bold" onClick={() => move(index, -1)}>위</button>
            <button type="button" className="text-[11px] font-bold" onClick={() => move(index, 1)}>아래</button>
            <input aria-label="사진 설명" value={item.caption} placeholder="사진 설명" onChange={(event) => setItems(items.map((current) => current.photoId === item.photoId ? { ...current, caption: event.target.value } : current))} className={`${inputClass} flex-1`} />
          </div>
        ))}
      </div>
      {/* 사진대지 서식은 이 영역만 나중에 바꾸면 됩니다. 원본 사진 파일은 읽기만 합니다. */}
      <article className="photo-sheet bg-white p-4 text-[#172B42]">
        <header className="flex items-center justify-between border-b border-[#172B42] pb-2">
          <div>
            <p className="text-lg font-black">이응도로안전</p>
            <p className="text-[11px]">010.8339.6557</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-black">사진대지</p>
            <p className="text-[11px]">{job?.siteName}</p>
            <p className="text-[11px]">시공 {job?.workDate}{job?.endDate && job.endDate !== job.workDate ? ` ~ ${job.endDate}` : ''}{job?.completedOn ? ` · 완료 ${job.completedOn}` : ''}</p>
          </div>
        </header>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {selected.map((item) => (
            <figure key={item.photoId} className="break-inside-avoid">
              <img src={`/api/admin/photos/${item.photoId}/file?variant=preview`} alt={item.caption || item.photo?.originalName || '현장 사진'} className="h-40 w-full border border-[#E2E8F0] object-contain" />
              <figcaption className="mt-1 text-[11px]">{PHOTO_PHASES.find((phase) => phase.id === item.photo?.phase)?.label} · {item.caption || '설명 없음'}{item.photo?.capturedAt ? ` · 촬영 ${item.photo.capturedAt}` : ''}</figcaption>
            </figure>
          ))}
        </div>
        {selected.length === 0 && <p className="mt-4 text-sm text-[#64748B]">선택한 사진이 없습니다.</p>}
      </article>
    </div>
  );
}
