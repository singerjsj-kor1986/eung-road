'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DailyPassword() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    const response = await fetch('/api/daily/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '비밀번호를 바꾸지 못했습니다.');
      return;
    }
    router.replace('/admin/login');
  };

  return (
    <main className="mx-auto w-full max-w-lg px-3 py-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-black">비밀번호 변경</h1>
        <Link href="/daily" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold">출퇴근</Link>
      </div>
      <form onSubmit={submit} className="mt-3 rounded-2xl border border-[#E2E8F0] bg-white p-3">
        <label className="block text-xs font-bold text-[#475569]">현재 비밀번호
          <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required />
        </label>
        <label className="mt-2 block text-xs font-bold text-[#475569]">새 비밀번호
          <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required />
        </label>
        <label className="mt-2 block text-xs font-bold text-[#475569]">새 비밀번호 확인
          <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-2 text-sm" required />
        </label>
        {error && <p className="mt-2 text-sm font-bold text-[#92400E]">{error}</p>}
        <button type="submit" disabled={pending} className="mt-3 w-full rounded-full bg-[#15803D] py-2.5 text-sm font-black text-white disabled:opacity-60">저장</button>
      </form>
    </main>
  );
}
