'use client';

import { FormEvent, useEffect, useState } from 'react';
import PlaceSearch from '@/components/admin/PlaceSearch';
import { loadApprovalCounts } from '@/components/admin/approvalCounts';
import { applyPhoneEdit } from '@/lib/admin/phone';
import { formatElapsed, formatKoreaTime, isLongPending, koreaDateKey, koreaDateTimeLocal, koreaMonthKey, SHIFT_STATUS_LABEL, type ShiftStatus } from '@/lib/admin/dailyRules';

const BANKS = ['국민', '신한', '우리', '하나', '농협', '기업', '카카오뱅크', '케이뱅크', '토스뱅크', '대구', '부산', '경남', '광주', '전북', '제주', '수협', '산업', '우체국', '새마을', '신협'];

interface Shift {
  id: string;
  workerName: string;
  workDate: string;
  jobId: string | null;
  jobLabel: string;
  siteIds?: string[];
  clockInAt: string;
  clockOutAt: string | null;
  originalClockInAt: string;
  originalClockOutAt: string | null;
  clockInAccuracy: number | null;
  clockOutAccuracy: number | null;
  clockInLat: number | null;
  clockInLng: number | null;
  clockOutLat: number | null;
  clockOutLng: number | null;
  status: ShiftStatus;
  attention: string[];
  rejectionReason: string;
  approvedBy: string;
  approvedAt: string | null;
  elapsedLabel: string;
  updatedAt?: string;
}

interface Summary {
  people: number;
  confirmedDays: number;
  confirmedElapsedMs: number;
  approved: number;
  pending: number;
  rejected: number;
  review: number;
}

interface Worker {
  id: string;
  accountId: string;
  displayName: string;
  status: 'active' | 'disabled';
  phone: string;
  address: string;
  bankName: string;
  accountHolder: string;
  accountMask: string;
  confirmedDays: number;
}

interface JobOption { id: string; siteName: string }

const buttonClass = 'rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#172B42]';

export default function DailyDesk() {
  const [tab, setTab] = useState<'approve' | 'month' | 'people'>('approve');
  const today = koreaDateKey(new Date());
  const [month, setMonth] = useState(koreaMonthKey(new Date()));
  const [name, setName] = useState('');
  const [status, setStatus] = useState('all');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [counts, setCounts] = useState({ pending: 0, review: 0, working: 0 });
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [jobs, setJobs] = useState<JobOption[]>([]);
  const [selected, setSelected] = useState<Shift | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showWorkerForm, setShowWorkerForm] = useState(false);
  const [editing, setEditing] = useState<Worker | null>(null);

  const loadShifts = async (target = month, queue = tab === 'approve') => {
    const params = new URLSearchParams({ month: target, name, status, queue: queue ? '1' : '0' });
    const response = await fetch(`/api/admin/daily-shifts?${params}`);
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '근무기록을 불러오지 못했습니다.');
      return;
    }
    setShifts(data.shifts ?? []);
    setSummary(data.summary ?? null);
    setCounts(data.counts ?? { pending: 0, review: 0, working: 0 });
  };

  const loadWorkers = async (target = month) => {
    const response = await fetch(`/api/admin/daily-workers?month=${target}`);
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '일용직 목록을 불러오지 못했습니다.');
      return;
    }
    setWorkers(data.workers ?? []);
  };

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (requested === 'approve' || requested === 'month' || requested === 'people') setTab(requested);
    let cancelled = false;
    fetch('/api/admin/jobs')
      .then(async (response) => {
        const data = await response.json();
        if (!cancelled && response.ok) setJobs((data.jobs ?? []).map((job: JobOption) => ({ id: job.id, siteName: job.siteName })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (tab === 'people') await loadWorkers(month);
      else await loadShifts(month, tab === 'approve');
    };
    run().catch(() => {
      if (!cancelled) setError('목록을 불러오지 못했습니다.');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, month]);

  const moveMonth = (delta: number) => {
    const [year, mon] = month.split('-').map(Number);
    const next = new Date(Date.UTC(year, mon - 1 + delta, 1));
    setMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const act = async (action: string, shift: Shift, extra: Record<string, string | string[] | null> = {}) => {
    setError('');
    setNotice('');
    const response = await fetch('/api/admin/daily-shifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, shiftId: shift.id, month, updatedAt: shift.updatedAt, ...extra }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '처리하지 못했습니다.');
      return;
    }
    setNotice('반영했습니다. 승인된 기록을 고치면 다시 승인이 필요합니다.');
    setSelected(null);
    void loadApprovalCounts(true);
    await loadShifts();
  };

  const openDetail = async (shift: Shift) => {
    setSelected(shift);
    const response = await fetch(`/api/admin/daily-shifts?events=${shift.id}`);
    const data = await response.json();
    if (!response.ok) {
      setEvents([]);
      return;
    }
    setEvents((data.events ?? []).map((event: { action: string; actorAccountId: string; createdAt: string; reason: string; beforeRecord: string; afterRecord: string }) => (
      `${formatKoreaTime(event.createdAt)} ${event.actorAccountId} ${event.action} ${event.reason} ${event.beforeRecord} → ${event.afterRecord}`
    )));
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {([['approve', '근무 승인'], ['month', '월별 근무 현황'], ['people', '일용직 등록']] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={tab === key ? 'rounded-full bg-[#15803D] px-3 py-2 text-xs font-black text-white' : buttonClass}>{label}</button>
        ))}
      </div>
      {error && <p className="text-sm font-bold text-[#92400E]">{error}</p>}
      {notice && <p className="text-sm font-bold text-[#15803D]">{notice}</p>}

      {tab !== 'people' && (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Count label="승인 대기" value={counts.pending} />
            <Count label="확인 필요" value={counts.review} />
            <Count label="근무 중" value={counts.working} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass} onClick={() => moveMonth(-1)}>이전달</button>
            <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold" />
            <button type="button" className={buttonClass} onClick={() => moveMonth(1)}>다음달</button>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="이름" className="w-24 rounded-full border border-[#E2E8F0] px-3 py-2 text-xs" />
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-full border border-[#E2E8F0] bg-white px-2 py-2 text-xs">
              <option value="all">전체</option>
              {Object.entries(SHIFT_STATUS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button type="button" className={buttonClass} onClick={() => loadShifts()}>조회</button>
            {tab === 'approve' && (
            <p className="text-xs text-[#64748B]">금일 신청 {shifts.filter((row) => row.status === 'pending' && row.workDate === today).length} · 이전 미승인 {shifts.filter((row) => row.status === 'pending' && row.workDate < today).length} · 확인 필요 {counts.review}</p>
          )}
          {tab === 'approve' && (
              <button type="button" className={buttonClass} onClick={() => act('bulk-approve', { id: '' } as Shift)}>정상 일괄 승인</button>
            )}
            {tab === 'month' && (
              <a className={buttonClass} href={`/api/admin/daily-shifts?format=csv&month=${month}&name=${encodeURIComponent(name)}`}>엑셀</a>
            )}
          </div>
          {tab === 'month' && summary && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <Count label="근무 인원" value={summary.people} />
              <Count label="확정 근무일수" value={summary.confirmedDays} />
              <Count label="확정 경과" value={formatElapsed(summary.confirmedElapsedMs) || '0시간 0분'} />
              <Count label="승인 완료" value={summary.approved} />
              <Count label="승인 대기" value={summary.pending} />
              <Count label="반려" value={summary.rejected} />
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-[#475569]">확정 일수와 시간은 승인 완료만, 출근일의 한국 날짜로 집계합니다. 경과시간은 휴게를 빼지 않았고 유급 근로시간이 아닙니다.</p>
          <div className="admin-scroll hidden rounded-xl border border-[#E2E8F0] bg-white lg:block">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>근무일</th>
                  <th>상태</th>
                  <th>출근</th>
                  <th>퇴근</th>
                  <th>경과</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((shift) => (
                  <tr key={shift.id}>
                    <td className="font-bold">{shift.workerName}</td>
                    <td>{shift.workDate}</td>
                    <td>{SHIFT_STATUS_LABEL[shift.status]}{isLongPending(shift.status, shift.workDate) ? ' · 장기 미승인' : ''}</td>
                    <td>{formatKoreaTime(shift.clockInAt)}</td>
                    <td>{shift.clockOutAt ? formatKoreaTime(shift.clockOutAt) : '-'}</td>
                    <td>{shift.elapsedLabel}</td>
                    <td>
                      <button type="button" className="mr-1 rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => openDetail(shift)}>상세</button>
                      {(shift.status === 'pending' || shift.status === 'review') && shift.clockOutAt && <button type="button" className="mr-1 rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => act('approve', shift)}>승인</button>}
                      {shift.status !== 'rejected' && <button type="button" className="rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => { const reason = window.prompt('반려 사유'); if (reason) act('reject', shift, { reason }); }}>반려</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tab === 'month' && (
            <div className="hidden overflow-auto rounded-xl border border-[#E2E8F0] bg-white lg:block">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>일용직</th>
                    <th>승인 근무일수</th>
                    <th>경과</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(shifts.filter((shift) => shift.status === 'approved').reduce<Record<string, { days: number; label: string }>>((sum, shift) => {
                    const current = sum[shift.workerName] ?? { days: 0, label: '' };
                    current.days += 1;
                    current.label = current.label ? `${current.label}, ${shift.elapsedLabel}` : shift.elapsedLabel;
                    sum[shift.workerName] = current;
                    return sum;
                  }, {})).map(([name, row]) => (
                    <tr key={name}>
                      <td className="font-bold">{name}</td>
                      <td>{row.days}</td>
                      <td>{row.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="space-y-2 lg:hidden">
            {shifts.map((shift) => (
              <article key={shift.id} className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-sm font-black">{shift.workerName} · {shift.workDate} · {SHIFT_STATUS_LABEL[shift.status]}{isLongPending(shift.status, shift.workDate) ? ' · 장기 미승인' : ''}</p>
                <p className="text-xs text-[#475569]">{formatKoreaTime(shift.clockInAt)} ~ {shift.clockOutAt ? formatKoreaTime(shift.clockOutAt) : '퇴근 없음'} {shift.elapsedLabel}</p>
                {shift.attention.length > 0 && <p className="text-xs font-bold text-[#92400E]">{shift.attention.join(' · ')}</p>}
                <div className="mt-2 flex flex-wrap gap-1">
                  <button type="button" className={buttonClass} onClick={() => openDetail(shift)}>상세</button>
                  {(shift.status === 'pending' || shift.status === 'review') && shift.clockOutAt && <button type="button" className={buttonClass} onClick={() => act('approve', shift)}>승인</button>}
                  {shift.status !== 'rejected' && <button type="button" className={buttonClass} onClick={() => {
                    const reason = window.prompt('반려 사유');
                    if (reason) act('reject', shift, { reason });
                  }}>반려</button>}
                </div>
              </article>
            ))}
          </div>
          {selected && (
            <ShiftDetail
              shift={selected}
              jobs={jobs}
              events={events}
              onClose={() => setSelected(null)}
              onSave={(extra) => act('edit', selected, extra)}
            />
          )}
        </>
      )}

      {tab === 'people' && (
        <WorkerPanel
          workers={workers}
          showForm={showWorkerForm}
          editing={editing}
          onToggle={() => { setShowWorkerForm((value) => !value); setEditing(null); }}
          onEdit={(worker) => { setEditing(worker); setShowWorkerForm(true); }}
          onChanged={async () => { setShowWorkerForm(false); setEditing(null); await loadWorkers(); }}
          onError={setError}
        />
      )}
    </div>
  );
}

function Count({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white px-2 py-2">
      <p className="text-[11px] font-bold text-[#475569]">{label}</p>
      <p className="text-sm font-black">{value}</p>
    </div>
  );
}

function mapLink(lat: number | null, lng: number | null): string {
  if (lat == null || lng == null) return '';
  return `https://map.naver.com/p/search/${lat},${lng}`;
}

function ShiftDetail({
  shift,
  jobs,
  events,
  onClose,
  onSave,
}: {
  shift: Shift;
  jobs: JobOption[];
  events: string[];
  onClose: () => void;
  onSave: (extra: Record<string, string | string[] | null>) => void;
}) {
  const [clockInAt, setClockInAt] = useState(koreaDateTimeLocal(shift.clockInAt));
  const [clockOutAt, setClockOutAt] = useState(koreaDateTimeLocal(shift.clockOutAt));
  const [jobIds, setJobIds] = useState<string[]>(shift.siteIds?.length ? shift.siteIds : (shift.jobId ? [shift.jobId] : []));
  const [reason, setReason] = useState('');
  const toggleJob = (id: string) => {
    setJobIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };
  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-3 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-black">근무 상세</h2>
        <button type="button" className={buttonClass} onClick={onClose}>닫기</button>
      </div>
      <p className="mt-2">{shift.workerName} · {shift.jobLabel || '현장 없음'}</p>
      <p>출근 {formatKoreaTime(shift.clockInAt)} · 퇴근 {shift.clockOutAt ? formatKoreaTime(shift.clockOutAt) : '-'}</p>
      <p>경과 {shift.elapsedLabel || '-'} · 휴게 미차감 · 유급시간 아님</p>
      <p>오차 출근 {shift.clockInAccuracy ?? '-'}m · 퇴근 {shift.clockOutAccuracy ?? '-'}m</p>
      <p>{shift.attention.join(' · ')}</p>
      {shift.approvedAt && <p>승인 {shift.approvedBy} · {formatKoreaTime(shift.approvedAt)}</p>}
      <div className="mt-2 flex gap-2">
        {mapLink(shift.clockInLat, shift.clockInLng) && <a className={buttonClass} href={mapLink(shift.clockInLat, shift.clockInLng)} target="_blank" rel="noreferrer">출근 위치</a>}
        {mapLink(shift.clockOutLat, shift.clockOutLng) && <a className={buttonClass} href={mapLink(shift.clockOutLat, shift.clockOutLng)} target="_blank" rel="noreferrer">퇴근 위치</a>}
      </div>
      <p className="mt-2 text-xs text-[#475569]">최초 기록 {formatKoreaTime(shift.originalClockInAt)} ~ {shift.originalClockOutAt ? formatKoreaTime(shift.originalClockOutAt) : '퇴근 원본 없음'}</p>
      <label className="mt-2 block text-xs font-bold">수정 출근
        <input type="datetime-local" value={clockInAt} onChange={(event) => setClockInAt(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-2 py-2" />
      </label>
      <label className="mt-2 block text-xs font-bold">수정 퇴근
        <input type="datetime-local" value={clockOutAt} onChange={(event) => setClockOutAt(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-2 py-2" />
      </label>
      <fieldset className="mt-2">
        <legend className="text-xs font-bold">현장</legend>
        <p className="text-[11px] text-[#475569]">여러 현장을 고를 수 있습니다. 근무일수는 이 날짜 1일로 계산합니다.</p>
        <div className="mt-1 max-h-40 space-y-1 overflow-auto">
          {jobs.map((job) => (
            <label key={job.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-[#E2E8F0] px-2 text-xs">
              <input type="checkbox" checked={jobIds.includes(job.id)} onChange={() => toggleJob(job.id)} />
              <span>{job.siteName}</span>
            </label>
          ))}
          {jobs.length === 0 && <p className="text-xs text-[#64748B]">연결할 현장이 없습니다.</p>}
        </div>
      </fieldset>
      <label className="mt-2 block text-xs font-bold">수정 사유
        <input value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-2 py-2" />
      </label>
      <button type="button" className="mt-2 rounded-full bg-[#15803D] px-3 py-2 text-xs font-black text-white" onClick={() => onSave({
        reason,
        clockInAt: clockInAt ? `${clockInAt}:00+09:00` : '',
        clockOutAt: clockOutAt ? `${clockOutAt}:00+09:00` : '',
        jobIds,
      })}>근무기록 수정</button>
      <div className="mt-3 space-y-1 text-[11px] leading-relaxed text-[#475569]">
        {events.map((line) => <p key={line}>{line}</p>)}
        {events.length === 0 && <p>변경 이력이 없습니다.</p>}
      </div>
    </section>
  );
}

function WorkerPanel({
  workers,
  showForm,
  editing,
  onToggle,
  onEdit,
  onChanged,
  onError,
}: {
  workers: Worker[];
  showForm: boolean;
  editing: Worker | null;
  onToggle: () => void;
  onEdit: (worker: Worker) => void;
  onChanged: () => Promise<void>;
  onError: (message: string) => void;
}) {
  return (
    <div className="space-y-2">
      <button type="button" className="rounded-full bg-[#15803D] px-3 py-2 text-xs font-black text-white" onClick={onToggle}>계정 등록</button>
      <p className="text-[11px] leading-relaxed text-[#475569]">주민등록번호는 법적 근거를 확인하기 전까지 입력하지 않습니다. 계좌번호는 목록에서 마스킹됩니다.</p>
      {showForm && <WorkerForm worker={editing} onChanged={onChanged} onError={onError} />}
      {workers.map((worker) => (
        <article key={worker.id} className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm">
          <p className="font-black">{worker.displayName} · {worker.phone || '-'} · {worker.status === 'active' ? '사용' : '중지'}</p>
          <p className="text-xs text-[#475569]">이번 달 확정 {worker.confirmedDays}일 · {worker.accountMask || '계좌 없음'}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            <button type="button" className={buttonClass} onClick={() => onEdit(worker)}>수정</button>
            <button type="button" className={buttonClass} onClick={async () => {
              const response = await fetch(`/api/admin/daily-workers/${worker.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: worker.status === 'active' ? 'disable' : 'enable' }),
              });
              const data = await response.json();
              if (!response.ok) onError(data.error ?? '상태를 바꾸지 못했습니다.');
              else await onChanged();
            }}>{worker.status === 'active' ? '사용 중지' : '다시 사용'}</button>
          </div>
          {editing?.id === worker.id && <WorkerDetail worker={worker} />}
        </article>
      ))}
    </div>
  );
}

function WorkerDetail({ worker }: { worker: Worker }) {
  const [purpose, setPurpose] = useState('');
  const [password, setPassword] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [error, setError] = useState('');
  const reveal = async () => {
    setAccountNumber('');
    const response = await fetch('/api/admin/daily-workers/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workerId: worker.id, purpose, password }),
    });
    const data = await response.json();
    if (!response.ok) setError(data.error ?? '계좌번호를 보지 못했습니다.');
    else setAccountNumber(data.accountNumber ?? '');
  };
  return (
    <div className="mt-2 border-t border-[#E2E8F0] pt-2 text-xs">
      <p>{worker.address || '주소 없음'} · {worker.bankName} {worker.accountHolder}</p>
      <p>아이디 {worker.accountId}</p>
      <label className="mt-2 block font-bold">조회 목적
        <input value={purpose} onChange={(event) => setPurpose(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-2 py-2" />
      </label>
      <label className="mt-2 block font-bold">본인 비밀번호
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-2 py-2" />
      </label>
      <button type="button" className={`${buttonClass} mt-2`} onClick={reveal}>계좌번호 보기</button>
      {accountNumber && <p className="mt-2 font-black">{accountNumber}</p>}
      {error && <p className="mt-1 font-bold text-[#92400E]">{error}</p>}
    </div>
  );
}

function WorkerForm({ worker, onChanged, onError }: { worker: Worker | null; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const [displayName, setDisplayName] = useState(worker?.displayName ?? '');
  const [accountId, setAccountId] = useState(worker?.accountId ?? '');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState(worker?.phone ?? '');
  const [address, setAddress] = useState(worker?.address ?? '');
  const [bankName, setBankName] = useState(worker?.bankName ?? '국민');
  const [customBank, setCustomBank] = useState(BANKS.includes(worker?.bankName ?? '') || !worker ? '' : worker.bankName);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState(worker?.accountHolder ?? '');
  const [active, setActive] = useState(worker?.status !== 'disabled');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const payload = {
      displayName,
      accountId,
      password,
      phone,
      address,
      bankName: bankName === 'custom' ? customBank : bankName,
      accountNumber,
      accountHolder,
      active,
      residentNumber: '',
    };
    const response = await fetch(worker ? `/api/admin/daily-workers/${worker.id}` : '/api/admin/daily-workers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) onError(data.error ?? '저장하지 못했습니다.');
    else await onChanged();
  };

  return (
    <form onSubmit={submit} className="daily-worker-form rounded-2xl border border-[#E2E8F0] bg-white p-3">
      <label className="block text-xs font-bold">이름
        <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required />
      </label>
      <label className="mt-2 block text-xs font-bold text-[#64748B]">주민등록번호
        <input disabled value="" placeholder="법적 근거 확인 후 사용" className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F4F6F8] px-3 py-2 text-sm" />
      </label>
      <label className="mt-2 block text-xs font-bold">전화번호
        <input value={phone} onChange={(event) => {
          const next = applyPhoneEdit(phone, event.target.value, event.target.selectionStart ?? event.target.value.length);
          setPhone(next.value);
        }} inputMode="tel" className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
      </label>
      <label className="mt-2 block text-xs font-bold">주소
        <input value={address} onChange={(event) => setAddress(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
      </label>
      <div className="mt-2"><PlaceSearch onUse={(pick) => setAddress(pick.address)} /></div>
      <label className="mt-2 block text-xs font-bold">은행
        <select value={BANKS.includes(bankName) ? bankName : 'custom'} onChange={(event) => setBankName(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm">
          {BANKS.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
          <option value="custom">직접 입력</option>
        </select>
      </label>
      {(bankName === 'custom' || !BANKS.includes(bankName)) && (
        <input value={customBank} onChange={(event) => { setCustomBank(event.target.value); setBankName('custom'); }} placeholder="은행명" className="mt-2 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
      )}
      <label className="mt-2 block text-xs font-bold">계좌번호
        <input value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 20))} inputMode="numeric" placeholder={worker ? '바꾸지 않으면 비움' : ''} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
      </label>
      <label className="mt-2 block text-xs font-bold">예금주
        <input value={accountHolder} onChange={(event) => setAccountHolder(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" />
      </label>
      <label className="mt-2 block text-xs font-bold">아이디
        <input value={accountId} onChange={(event) => setAccountId(event.target.value)} autoCapitalize="none" className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required />
      </label>
      <label className="mt-2 block text-xs font-bold">{worker ? '비밀번호 초기화' : '비밀번호'}
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required={!worker} />
      </label>
      {!worker && (
        <label className="mt-2 flex items-center gap-2 text-xs font-bold">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> 계정 사용
        </label>
      )}
      <button type="submit" disabled={pending} className="mt-3 w-full rounded-full bg-[#15803D] py-2.5 text-sm font-black text-white disabled:opacity-60">{pending ? '저장 중' : '저장'}</button>
    </form>
  );
}
