'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminRole } from '@/lib/admin/actor';

interface AccountEvent {
  id: string;
  actorAccountId: string;
  action: string;
  targetAccountId: string;
  createdAt: string;
}

const ACTION_LABEL: Record<string, string> = {
  owner_migrated: '대표 계정 전환',
  owner_id_changed: '대표 아이디 변경',
  owner_password_changed: '대표 비밀번호 변경',
  owner_recovery_rotated: '복구 코드 재발급',
  owner_recovered: '복구 코드로 계정 복구',
  staff_created: '직원 등록',
  staff_updated: '직원 정보 수정',
  staff_password_reset: '직원 비밀번호 초기화',
  staff_disabled: '직원 사용 중지',
  staff_enabled: '직원 다시 사용',
  staff_password_changed: '직원 비밀번호 변경',
};

const fieldClass = 'mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]';

export default function AccountManager({ role, accountId: knownId = '' }: { role: AdminRole; accountId?: string }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState('');
  const [migrated, setMigrated] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [events, setEvents] = useState<AccountEvent[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextId, setNextId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [panel, setPanel] = useState<'id' | 'password' | 'recovery' | 'migrate' | null>(null);

  const load = async () => {
    const response = await fetch('/api/admin/account');
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? '계정 정보를 불러오지 못했습니다.');
      return;
    }
    setAccountId(data.accountId ?? '');
    setMigrated(Boolean(data.migrated));
    setStorageReady(Boolean(data.storageReady));
    setEvents(data.events ?? []);
  };

  useEffect(() => {
    if (role !== 'owner') {
      setAccountId(knownId);
      return;
    }
    let cancelled = false;
    fetch('/api/admin/account')
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(data.error ?? '계정 정보를 불러오지 못했습니다.');
          return;
        }
        setAccountId(data.accountId ?? '');
        setMigrated(Boolean(data.migrated));
        setStorageReady(Boolean(data.storageReady));
        setEvents(data.events ?? []);
      })
      .catch(() => {
        if (!cancelled) setError('계정 정보를 불러오지 못했습니다.');
      });
    return () => {
      cancelled = true;
    };
  }, [role, knownId]);

  const submit = async (event: FormEvent, action: string) => {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    setRecoveryCode('');
    const response = await fetch('/api/admin/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, currentPassword, accountId: nextId, newPassword, confirmPassword }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '계정 정보를 저장하지 못했습니다.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    if (data.recoveryCode) setRecoveryCode(data.recoveryCode);
    if (data.relogin) {
      setNotice(data.recoveryCode
        ? '전환했습니다. 복구 코드를 저장한 뒤 새 아이디로 다시 로그인하세요.'
        : '저장했습니다. 이전 로그인 세션은 끊겼습니다. 다시 로그인하세요.');
      return;
    }
    setNotice('복구 코드를 새로 발급했습니다. 이 화면을 벗어나기 전에 저장하세요.');
    await load();
  };

  const goLogin = () => {
    router.replace('/admin/login');
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-black">{role === 'owner' ? '대표 계정' : '내 비밀번호'}</h2>
        {role === 'owner' && <p className="mt-1 text-sm font-bold">아이디 {accountId || '-'}</p>}
      </div>

      {role === 'owner' && !storageReady && (
        <p className="rounded-2xl border border-[#FDE68A]/40 bg-[#FDE68A]/10 px-4 py-3 text-sm leading-relaxed text-[#FDE68A]">
          대표 계정을 데이터베이스로 전환하려면 Supabase SQL Editor에서 supabase/owner-account.sql 을 먼저 실행하세요. 기존 직원, 현장, 사진, 시공 실적은 삭제되지 않습니다.
        </p>
      )}

      {role === 'owner' && storageReady && !migrated && (
        <button type="button" onClick={() => setPanel(panel === 'migrate' ? null : 'migrate')} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">계정 전환</button>
      )}

      {role === 'owner' && storageReady && !migrated && panel === 'migrate' && (
        <form onSubmit={(event) => submit(event, 'migrate')} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <p className="text-sm leading-relaxed text-white/60">현재 환경변수 비밀번호를 확인한 뒤, 일반 아이디와 새 비밀번호를 데이터베이스에 해시로 저장합니다. 전환 후에는 환경변수 비밀번호로 로그인할 수 없습니다.</p>
          <PasswordFields
            currentPassword={currentPassword}
            nextId={nextId}
            newPassword={newPassword}
            confirmPassword={confirmPassword}
            showId
            onCurrent={setCurrentPassword}
            onId={setNextId}
            onPassword={setNewPassword}
            onConfirm={setConfirmPassword}
          />
          <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">
            {pending ? '전환 중...' : '데이터베이스로 전환'}
          </button>
        </form>
      )}

      {role === 'owner' && migrated && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPanel(panel === 'id' ? null : 'id')} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">아이디 변경</button>
          <button type="button" onClick={() => setPanel(panel === 'password' ? null : 'password')} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">비밀번호 변경</button>
          <button type="button" onClick={() => setPanel(panel === 'recovery' ? null : 'recovery')} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">복구 코드</button>
        </div>
      )}

      {role === 'owner' && migrated && panel === 'id' && (
        <form onSubmit={(event) => submit(event, 'update')} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <PasswordFields
            currentPassword={currentPassword}
            nextId={nextId}
            newPassword=""
            confirmPassword=""
            showId
            showPassword={false}
            idPlaceholder=""
            onCurrent={setCurrentPassword}
            onId={setNextId}
            onPassword={() => undefined}
            onConfirm={() => undefined}
          />
          <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">아이디 저장</button>
        </form>
      )}

      {role === 'owner' && migrated && panel === 'password' && (
        <form onSubmit={(event) => submit(event, 'update')} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <PasswordFields
            currentPassword={currentPassword}
            nextId=""
            newPassword={newPassword}
            confirmPassword={confirmPassword}
            showId={false}
            onCurrent={setCurrentPassword}
            onId={setNextId}
            onPassword={setNewPassword}
            onConfirm={setConfirmPassword}
          />
          <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">비밀번호 저장</button>
        </form>
      )}

      {role === 'owner' && migrated && panel === 'recovery' && (
        <form onSubmit={(event) => submit(event, 'rotate-recovery')} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <label className="block text-xs font-bold text-white/50">
            현재 비밀번호
            <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className={fieldClass} required />
          </label>
          <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl border border-white/15 py-3 text-sm font-bold">복구 코드 재발급</button>
        </form>
      )}

      {role !== 'owner' && (
        <button type="button" onClick={() => setPanel(panel === 'password' ? null : 'password')} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold">비밀번호 변경</button>
      )}

      {role !== 'owner' && panel === 'password' && (
        <form onSubmit={(event) => submit(event, 'staff-password')} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <p className="text-xs text-white/45">아이디 · {accountId}</p>
          <PasswordFields
            currentPassword={currentPassword}
            nextId=""
            newPassword={newPassword}
            confirmPassword={confirmPassword}
            showId={false}
            onCurrent={setCurrentPassword}
            onId={setNextId}
            onPassword={setNewPassword}
            onConfirm={setConfirmPassword}
          />
          <button type="submit" disabled={pending} className="mt-4 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">
            {pending ? '저장 중...' : '비밀번호 변경'}
          </button>
        </form>
      )}

      {recoveryCode && (
        <div className="rounded-3xl border border-[#22C55E]/40 bg-[#22C55E]/10 p-4">
          <p className="text-sm font-bold text-[#86EFAC]">복구 코드는 지금만 표시됩니다.</p>
          <p className="mt-2 break-all font-mono text-lg font-black tracking-wide">{recoveryCode}</p>
          <p className="mt-2 text-xs leading-relaxed text-white/60">비밀번호를 잊으면 로그인 화면의 대표 계정 복구에서 이 코드를 사용합니다. 코드는 저장소에 평문으로 남지 않습니다.</p>
        </div>
      )}

      {notice && <p className="text-sm text-[#86EFAC]">{notice}</p>}
      {error && <p className="text-sm text-[#FDE68A]">{error}</p>}
      {notice.includes('다시 로그인') && (
        <button type="button" onClick={goLogin} className="w-full rounded-xl border border-white/15 py-3 text-sm font-bold">로그인 화면으로</button>
      )}

      {role === 'owner' && (
        <details className="rounded-3xl border border-white/10 bg-[#020617] p-4">
          <summary className="cursor-pointer text-sm font-black">계정 변경 이력</summary>
          <div className="mt-3 space-y-2">
            {events.map((event) => (
              <p key={event.id} className="text-xs leading-relaxed text-white/70">
                <span className="font-bold text-white">{ACTION_LABEL[event.action] ?? event.action}</span>
                <span className="text-white/40"> · {event.targetAccountId} · {event.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </p>
            ))}
            {events.length === 0 && <p className="text-xs text-white/40">기록된 변경이 없습니다.</p>}
          </div>
        </details>
      )}
    </div>
  );
}

function PasswordFields({
  currentPassword,
  nextId,
  newPassword,
  confirmPassword,
  showId,
  showPassword = true,
  idPlaceholder,
  onCurrent,
  onId,
  onPassword,
  onConfirm,
}: {
  currentPassword: string;
  nextId: string;
  newPassword: string;
  confirmPassword: string;
  showId: boolean;
  showPassword?: boolean;
  idPlaceholder?: string;
  onCurrent: (value: string) => void;
  onId: (value: string) => void;
  onPassword: (value: string) => void;
  onConfirm: (value: string) => void;
}) {
  return (
    <>
      <label className="mt-3 block text-xs font-bold text-white/50">
        현재 비밀번호
        <input type="password" value={currentPassword} onChange={(event) => onCurrent(event.target.value)} autoComplete="current-password" className={fieldClass} required />
      </label>
      {showId && (
        <label className="mt-3 block text-xs font-bold text-white/50">
          새 아이디
          <input value={nextId} onChange={(event) => onId(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={idPlaceholder ?? '영문 소문자로 시작, 3~32자'} className={fieldClass} required={!idPlaceholder} />
        </label>
      )}
      {showPassword && (
        <>
          <label className="mt-3 block text-xs font-bold text-white/50">
            새 비밀번호
            <input type="password" value={newPassword} onChange={(event) => onPassword(event.target.value)} autoComplete="new-password" className={fieldClass} required />
          </label>
          <label className="mt-3 block text-xs font-bold text-white/50">
            새 비밀번호 확인
            <input type="password" value={confirmPassword} onChange={(event) => onConfirm(event.target.value)} autoComplete="new-password" className={fieldClass} required />
          </label>
        </>
      )}
    </>
  );
}
