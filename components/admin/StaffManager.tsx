'use client';

import { FormEvent, useEffect, useState } from 'react';

interface StaffAccount {
  id: string;
  accountId: string;
  displayName: string;
  status: 'pending' | 'active' | 'disabled';
  accessLevel: 'staff' | 'admin';
  deletedAt?: string | null;
}

const STATUS_LABEL = {
  pending: '승인 대기',
  active: '사용 중',
  disabled: '사용 중지',
} as const;

const DUTY_LABEL = { staff: '일반 직원', admin: '경리' } as const;

export default function StaffManager({ canManage }: { canManage: boolean }) {
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [password, setPassword] = useState('');
  const [accessLevel, setAccessLevel] = useState<'staff' | 'admin'>('staff');
  const [editAccess, setEditAccess] = useState<'staff' | 'admin'>('staff');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  const load = async (deleted = showDeleted) => {
    const response = await fetch(deleted ? '/api/admin/staff?deleted=1' : '/api/admin/staff');
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '직원 목록을 불러오지 못했습니다.');
      return;
    }
    setStaff(data.staff ?? []);
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/staff')
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(data.error ?? '직원 목록을 불러오지 못했습니다.');
          return;
        }
        setStaff(data.staff ?? []);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setError('직원 목록을 불러오지 못했습니다.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    const response = await fetch('/api/admin/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName, accountId, password, accessLevel }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '직원 계정을 등록하지 못했습니다.');
      return;
    }
    setDisplayName('');
    setAccountId('');
    setPassword('');
    setAccessLevel('staff');
    setCreating(false);
    setNotice('계정을 등록했습니다. 같은 아이디와 비밀번호로 로그인할 수 있습니다.');
    await load();
  };

  const save = async (event: FormEvent, resetPassword = false) => {
    event.preventDefault();
    if (!editingId) return;
    if (resetPassword && !editPassword) {
      setError('초기화할 새 비밀번호를 입력하세요.');
      return;
    }
    setError('');
    setNotice('');
    setPending(true);
    const changedPassword = resetPassword && editPassword.length > 0;
    const response = await fetch(`/api/admin/staff/${editingId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update',
        displayName: editName,
        accountId: editAccountId,
        password: changedPassword ? editPassword : '',
        accessLevel: editAccess,
      }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '직원 계정을 수정하지 못했습니다.');
      return;
    }
    setEditingId(null);
    setEditPassword('');
    setNotice(changedPassword
      ? '비밀번호를 저장했습니다. 이전 로그인 세션은 끊기고, 새 비밀번호로 로그인할 수 있습니다.'
      : '계정 정보를 저장했습니다.');
    await load();
  };

  const setActive = async (item: StaffAccount, active: boolean) => {
    const message = item.status === 'pending'
      ? `${item.displayName} 계정에 권한을 부여하면 로그인할 수 있습니다. 진행할까요?`
      : active
        ? `${item.displayName} 계정을 다시 사용할까요?`
        : `${item.displayName} 계정을 중지하고 로그인 세션을 끊을까요?`;
    if (!window.confirm(message)) return;
    setError('');
    const response = await fetch(`/api/admin/staff/${item.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: active ? 'enable' : 'disable' }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '직원 계정을 수정하지 못했습니다.');
      return;
    }
    await load();
  };

  const removeOrRestore = async (item: StaffAccount, restore: boolean) => {
    const message = restore
      ? `${item.displayName} 계정을 복구할까요? 이전 로그인 세션은 다시 쓰지 않습니다.`
      : `${item.displayName} 계정을 삭제할까요? 로그인할 수 없게 되고, 출퇴근과 인사 기록은 남습니다.`;
    if (!window.confirm(message)) return;
    setPending(true);
    setError('');
    const response = await fetch(`/api/admin/staff/${item.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: restore ? 'restore' : 'delete' }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '계정을 처리하지 못했습니다.');
      return;
    }
    setNotice(restore ? '계정을 복구했습니다.' : '계정을 삭제하고 로그인 세션을 끊었습니다.');
    await load();
  };

  const editForm = editingId ? (
    <form onSubmit={(event) => save(event, false)} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
      <label className="block text-xs font-bold text-white/50">이름
        <input value={editName} onChange={(event) => setEditName(event.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
      </label>
      <label className="mt-3 block text-xs font-bold text-white/50">아이디
        <input value={editAccountId} onChange={(event) => setEditAccountId(event.target.value)} autoCapitalize="none" className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
      </label>
      <label className="mt-3 block text-xs font-bold text-white/50">새 비밀번호
        <input type="password" value={editPassword} onChange={(event) => setEditPassword(event.target.value)} autoComplete="new-password" placeholder="바꾸지 않으면 비워 두세요" className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" />
      </label>
      <label className="mt-3 block text-xs font-bold text-white/50">직무 및 권한
        <select value={editAccess} onChange={(event) => setEditAccess(event.target.value === 'admin' ? 'admin' : 'staff')} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]">
          <option value="admin">경리 · 관리자 권한</option>
          <option value="staff">일반 직원 · 직원 권한</option>
        </select>
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className="rounded-xl bg-[#22C55E] px-3 py-2 text-xs font-black text-[#020617] disabled:opacity-60">{pending ? '저장 중' : '수정 저장'}</button>
        <button type="button" disabled={pending} onClick={(event) => save(event as unknown as FormEvent, true)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">비밀번호 초기화</button>
        <button type="button" onClick={() => setEditingId(null)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">취소</button>
      </div>
    </form>
  ) : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-black">권한관리</h2>
        {canManage && (
          <div className="flex gap-2">
            <button type="button" onClick={() => { const next = !showDeleted; setShowDeleted(next); setEditingId(null); void load(next); }} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">{showDeleted ? '사용 계정' : '삭제된 계정'}</button>
            <button type="button" onClick={() => setCreating((value) => !value)} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">계정 등록</button>
          </div>
        )}
      </div>

      {canManage && creating && <form onSubmit={create} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
        <label className="block text-xs font-bold text-white/50">
          이름
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
        </label>
        <label className="mt-3 block text-xs font-bold text-white/50">
          아이디
          <input value={accountId} onChange={(event) => setAccountId(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
        </label>
        <label className="mt-3 block text-xs font-bold text-white/50">
          비밀번호
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
        </label>
        <label className="mt-3 block text-xs font-bold text-white/50">
          직무 및 권한
          <select value={accessLevel} onChange={(event) => setAccessLevel(event.target.value === 'admin' ? 'admin' : 'staff')} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]">
            <option value="admin">경리 · 관리자 권한</option>
            <option value="staff">일반 직원 · 직원 권한</option>
          </select>
        </label>
        <p className="mt-3 text-xs text-white/50">등록한 계정은 바로 사용할 수 있습니다. 사용 중지는 목록에서 바꿉니다.</p>
        <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">
          {pending ? '등록 중...' : '계정 등록'}
        </button>
      </form>}

      {error && <p className="text-sm text-[#FDE68A]">{error}</p>}
      {notice && <p className="text-sm text-[#86EFAC]">{notice}</p>}
      <div className="hidden lg:block">{editForm}</div>

      <div className="admin-scroll hidden rounded-xl border border-[#E2E8F0] bg-white lg:block">
        <table className="admin-table">
          <thead>
            <tr>
              <th>이름</th>
              <th>아이디</th>
              <th>직무</th>
              <th>권한</th>
              <th>사용 상태</th>
              {canManage && <th>관리</th>}
            </tr>
          </thead>
          <tbody>
            {staff.map((item) => (
              <tr key={item.id}>
                <td className="font-bold">{item.displayName}</td>
                <td>{item.accountId}</td>
                <td>{DUTY_LABEL[item.accessLevel]}</td>
                <td>{item.accessLevel === 'admin' ? '관리자' : '직원'}</td>
                <td>{STATUS_LABEL[item.status]}</td>
                {canManage && (
                  <td>
                    <button type="button" className="mr-1 rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => { setEditingId(item.id); setEditName(item.displayName); setEditAccountId(item.accountId); setEditPassword(''); setEditAccess(item.accessLevel === 'admin' ? 'admin' : 'staff'); }}>수정</button>
                    {showDeleted ? <button type="button" className="rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => void removeOrRestore(item, true)}>복구</button> : <>
                      <button type="button" className="mr-1 rounded border px-1.5 py-1 text-[11px] font-bold" onClick={() => setActive(item, item.status !== 'active')}>{item.status === 'pending' ? '권한 부여' : item.status === 'disabled' ? '활성화' : '중지'}</button>
                      <button type="button" className="rounded border px-1.5 py-1 text-[11px] font-bold text-[#B91C1C]" onClick={() => void removeOrRestore(item, false)}>삭제</button>
                    </>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 lg:hidden">
        {staff.map((item) => (
          <article key={item.id} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
            {canManage && editingId === item.id ? (
              <form onSubmit={(event) => save(event, false)} className="space-y-3">
                <label className="block text-xs font-bold text-white/50">
                  이름
                  <input value={editName} onChange={(event) => setEditName(event.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
                </label>
                <label className="block text-xs font-bold text-white/50">
                  아이디
                  <input value={editAccountId} onChange={(event) => setEditAccountId(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" required />
                </label>
                <label className="block text-xs font-bold text-white/50">
                  새 비밀번호
                  <input type="password" value={editPassword} onChange={(event) => setEditPassword(event.target.value)} autoComplete="new-password" placeholder="바꾸지 않으면 비워 두세요" className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]" />
                </label>
                <label className="block text-xs font-bold text-white/50">
                  직무 및 권한
                  <select value={editAccess} onChange={(event) => setEditAccess(event.target.value === 'admin' ? 'admin' : 'staff')} className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]">
                    <option value="admin">경리 · 관리자 권한</option>
                    <option value="staff">일반 직원 · 직원 권한</option>
                  </select>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="rounded-xl bg-[#22C55E] px-3 py-2 text-xs font-black text-[#020617]">수정 저장</button>
                  <button
                    type="button"
                    onClick={(event) => save(event as unknown as FormEvent, true)}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold"
                  >
                    비밀번호 초기화
                  </button>
                  <button type="button" onClick={() => setEditingId(null)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">취소</button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-black">{item.displayName}</h3>
                    <p className="truncate text-xs text-white/45">{item.accountId} · {DUTY_LABEL[item.accessLevel] ?? '일반 직원'}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-[11px] font-bold">{STATUS_LABEL[item.status]}</span>
                </div>
                {canManage && <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditName(item.displayName);
                      setEditAccountId(item.accountId);
                      setEditPassword('');
                      setEditAccess(item.accessLevel === 'admin' ? 'admin' : 'staff');
                    }}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold"
                  >
                    수정
                  </button>
                  <button type="button" onClick={() => void removeOrRestore(item, showDeleted)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">{showDeleted ? '복구' : '삭제'}</button>
                  {item.status === 'pending' ? (
                    <button type="button" onClick={() => setActive(item, true)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">권한 부여</button>
                  ) : item.status === 'disabled' ? (
                    <button type="button" onClick={() => setActive(item, true)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">다시 활성화</button>
                  ) : (
                    <button type="button" onClick={() => setActive(item, false)} className="rounded-xl border border-[#FDE68A]/40 px-3 py-2 text-xs font-bold text-[#FDE68A]">비활성화</button>
                  )}
                </div>}
              </>
            )}
          </article>
        ))}
        {loaded && staff.length === 0 && !error && <p className="text-sm text-white/40">등록된 직원 계정이 없습니다.</p>}
      </div>
    </div>
  );
}
