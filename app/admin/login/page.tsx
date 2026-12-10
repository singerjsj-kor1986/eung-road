'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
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
      body: JSON.stringify({ email, password }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '로그인하지 못했습니다.');
      return;
    }
    router.replace('/admin');
    router.refresh();
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0F172A] px-4 text-white">
      <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#020617] p-6">
        <p className="text-[10px] font-black tracking-[0.35em] text-[#22C55E]">FIELD ADMIN</p>
        <h1 className="mt-2 text-2xl font-black">관리자 로그인</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/50">로그인한 관리자만 현장 정보를 등록하거나 수정할 수 있습니다.</p>
        <label className="mt-5 block text-xs font-bold text-white/50">
          이메일
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]"
            required
          />
        </label>
        <label className="mt-3 block text-xs font-bold text-white/50">
          비밀번호
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-3 text-sm outline-none focus:border-[#22C55E]"
            required
          />
        </label>
        {error && <p className="mt-3 text-sm text-[#FDE68A]">{error}</p>}
        <button type="submit" disabled={pending} className="mt-5 w-full rounded-xl bg-[#22C55E] py-3 text-sm font-black text-[#020617] disabled:opacity-60">
          {pending ? '확인 중...' : '로그인'}
        </button>
      </form>
    </main>
  );
}
