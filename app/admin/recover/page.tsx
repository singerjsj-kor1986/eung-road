'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import BrandMark from '@/components/admin/BrandMark';

const fieldClass = 'mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-3 text-base text-[#172B42] outline-none focus:border-[#15803D]';

export default function RecoverOwnerPage() {
  const [recoveryCode, setRecoveryCode] = useState('');
  const [accountId, setAccountId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [nextCode, setNextCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    setNextCode('');
    const response = await fetch('/api/admin/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recoveryCode, accountId, newPassword, confirmPassword }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '계정을 복구하지 못했습니다.');
      return;
    }
    setNewPassword('');
    setConfirmPassword('');
    setRecoveryCode('');
    setNextCode(data.recoveryCode ?? '');
    if (data.accountId) setAccountId(data.accountId);
  };

  return (
    <main className="field-admin flex min-h-screen items-center justify-center bg-[#F4F6F8] px-4 py-8 text-[#172B42]">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
        <BrandMark subtitle="안전을 긋다, 원칙을 세우다." />
        <h1 className="mt-4 text-xl font-black text-[#172B42]">대표 계정 복구</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#475569]">전환할 때 저장한 복구 코드로 비밀번호를 다시 정합니다. 환경변수 비밀번호는 사용하지 않으며, 기존 로그인 세션은 끊깁니다.</p>
        <label className="mt-4 block text-xs font-bold text-[#475569]">
          복구 코드
          <input value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={fieldClass} required />
        </label>
        <label className="mt-3 block text-xs font-bold text-[#475569]">
          아이디
          <input value={accountId} onChange={(event) => setAccountId(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="바꾸지 않으면 비워 두세요" className={fieldClass} />
        </label>
        <label className="mt-3 block text-xs font-bold text-[#475569]">
          새 비밀번호
          <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" className={fieldClass} required />
        </label>
        <label className="mt-3 block text-xs font-bold text-[#475569]">
          새 비밀번호 확인
          <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" className={fieldClass} required />
        </label>
        {error && <p className="mt-3 text-sm font-bold text-[#92400E]">{error}</p>}
        {nextCode && (
          <div className="mt-3 rounded-2xl border border-[#15803D]/30 bg-[#F0FDF4] p-3">
            <p className="text-xs font-bold text-[#166534]">새 복구 코드입니다. 지금만 표시됩니다.</p>
            <p className="mt-1 break-all font-mono text-base font-black text-[#172B42]">{nextCode}</p>
          </div>
        )}
        <button type="submit" disabled={pending} className="mt-4 w-full rounded-full bg-[#15803D] py-3 text-sm font-black text-white disabled:opacity-60">
          {pending ? '확인 중...' : '비밀번호 다시 설정'}
        </button>
        <Link href="/admin/login" className="mt-3 block text-center text-xs font-bold text-[#475569]">로그인으로 돌아가기</Link>
      </form>
    </main>
  );
}
