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
  const [remember, setRemember] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError('');
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loginId, password, remember }),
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
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-bold text-[#475569]">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          이 기기에 로그인 유지
        </label>
        <p className="mt-1 text-[11px] leading-relaxed text-[#64748B]">개인 기기에서만 선택하세요. 대표와 경리는 7일, 직원과 일용직은 30일까지 유지됩니다.</p>
        {error && <p className="mt-3 text-sm font-bold text-[#92400E]">{error}</p>}
        <button type="submit" disabled={pending} className="mt-4 h-12 w-full rounded-full bg-[#15803D] text-sm font-black text-white disabled:opacity-60">
          {pending ? '처리 중' : '로그인'}
        </button>
        {error && !pending && <button type="submit" className="mt-2 h-11 w-full rounded-full border text-sm font-bold">다시 시도</button>}
        <Link href="/admin/signup" className="mt-3 block min-h-11 text-center text-sm font-bold leading-[44px] text-[#15803D]">회원가입</Link>
        <Link href="/admin/recover" className="mt-1 block text-center text-xs font-bold text-[#475569]">대표 계정 복구</Link>
      </form>
    </main>
  );
}
