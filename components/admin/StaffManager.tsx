'use client';

import { FormEvent, useEffect, useState } from 'react';

interface StaffAccount {
  id: string;
  accountId: string;
  displayName: string;
  status: 'pending' | 'active' | 'disabled';
}

const STATUS_LABEL = {
  pending: '승인 대기',
  active: '사용 중',
  disabled: '사용 중지',
} as const;

export default function StaffManager() {
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [password, setPassword] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);

  const load = async () => {
    const response = await fetch('/api/admin/staff');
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
      body: JSON.stringify({ displayName, accountId, password }),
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
    setNotice('직원 계정을 등록했습니다. 같은 아이디와 비밀번호로 로그인할 수 있습니다.');
    await load();
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingId) return;
    setError('');
    setNotice('');
    const changedPassword = editPassword.length > 0;
    const response = await fetch(`/api/admin/staff/${editingId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update',
        displayName: editName,
        accountId: editAccountId,
        password: editPassword,
      }),
    });
    const data = await response.json();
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
    const message = active ? `${item.displayName} 계정을 다시 사용할까요?` : `${item.displayName} 계정을 중지하고 로그인 세션을 끊을까요?`;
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

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-black tracking-[0.35em] text-[#22C55E]">STAFF</p>
        <h2 className="mt-1 text-xl font-black">직원 계정</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/50">이름, 아이디, 비밀번호를 등록하면 같은 로그인 화면에서 직원 권한으로 들어옵니다.</p>
      </div>

      <form onSubmit={create} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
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
        <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">
          {pending ? '등록 중...' : '직원 등록'}
        </button>
      </form>

      {error && <p className="text-sm text-[#FDE68A]">{error}</p>}
      {notice && <p className="text-sm text-[#86EFAC]">{notice}</p>}

      <div className="space-y-3">
        {staff.map((item) => (
          <article key={item.id} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
            {editingId === item.id ? (
              <form onSubmit={save} className="space-y-3">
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
                <div className="flex gap-2">
                  <button type="submit" className="rounded-xl bg-[#22C55E] px-3 py-2 text-xs font-black text-[#020617]">저장</button>
                  <button type="button" onClick={() => setEditingId(null)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">취소</button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-black">{item.displayName}</h3>
                    <p className="truncate text-xs text-white/45">{item.accountId}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-[11px] font-bold">{STATUS_LABEL[item.status]}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditName(item.displayName);
                      setEditAccountId(item.accountId);
                      setEditPassword('');
                    }}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold"
                  >
                    수정
                  </button>
                  {item.status === 'disabled' ? (
                    <button type="button" onClick={() => setActive(item, true)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold">다시 활성화</button>
                  ) : (
                    <button type="button" onClick={() => setActive(item, false)} className="rounded-xl border border-[#FDE68A]/40 px-3 py-2 text-xs font-bold text-[#FDE68A]">비활성화</button>
                  )}
                </div>
              </>
            )}
          </article>
        ))}
        {staff.length === 0 && !error && <p className="text-sm text-white/40">등록된 직원 계정이 없습니다.</p>}
      </div>
    </div>
  );
}
