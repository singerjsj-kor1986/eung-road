'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import BrandMark from '@/components/admin/BrandMark';

export default function AdminLoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginId, password }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '로그인하지 못했습니다.');
      return;
    }
    router.replace(data.role === 'daily' ? '/daily' : '/admin');
    router.refresh();
  };

  return (
    <main className="field-admin flex min-h-screen items-center justify-center bg-[#F4F6F8] px-4 py-8 text-[#172B42]">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
        <BrandMark subtitle="안전을 긋다, 원칙을 세우다." />
        <h1 className="mt-4 text-xl font-black text-[#172B42]">현장관리 로그인</h1>
        <label className="mt-4 block text-xs font-bold text-[#475569]">
          아이디
          <input
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={loginId}
            onChange={(event) => setLoginId(event.target.value)}
            className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-3 text-base text-[#172B42] outline-none focus:border-[#15803D]"
            required
          />
        </label>
        <label className="mt-3 block text-xs font-bold text-[#475569]">
          비밀번호
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-3 text-base text-[#172B42] outline-none focus:border-[#15803D]"
            required
          />
        </label>
        {error && <p className="mt-3 text-sm font-bold text-[#92400E]">{error}</p>}
        <button type="submit" disabled={pending} className="mt-4 w-full rounded-full bg-[#15803D] py-3 text-sm font-black text-white disabled:opacity-60">
          {pending ? '확인 중...' : '로그인'}
        </button>
        <Link href="/admin/recover" className="mt-3 block text-center text-xs font-bold text-[#475569]">대표 계정 복구</Link>
      </form>
    </main>
  );
}
