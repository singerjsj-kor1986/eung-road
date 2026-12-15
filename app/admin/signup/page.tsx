'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import BrandMark from '@/components/admin/BrandMark';

export default function SignupPage() {
  const [kind, setKind] = useState<'staff' | 'daily'>('daily');
  const [form, setForm] = useState({
    name: '', accountId: '', password: '', passwordConfirm: '', phone: '', address: '',
    bankName: '', accountNumber: '', accountHolder: '', signupCode: '',
  });
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setMessage('');
    const response = await fetch('/api/admin/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, ...form }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setMessage(data.error ?? '가입하지 못했습니다. 다시 시도하세요.');
      return;
    }
    setMessage(kind === 'staff' ? '가입했습니다. 대표가 권한을 부여한 뒤 로그인할 수 있습니다.' : '가입했습니다. 로그인 화면에서 출퇴근을 사용할 수 있습니다.');
  };

  const field = (key: keyof typeof form, label: string, type = 'text', autoComplete = 'off') => (
    <label className="mt-3 block text-xs font-bold text-[#475569]">
      {label}
      <input
        type={type}
        autoComplete={autoComplete}
        value={form[key]}
        onChange={(event) => set(key)(event.target.value)}
        className="mt-1 w-full rounded-xl border border-[#E2E8F0] px-3 py-3 text-base outline-none focus:border-[#15803D]"
        required={key !== 'signupCode' || kind === 'staff'}
      />
    </label>
  );

  return (
    <main className="field-admin min-h-screen bg-[#F4F6F8] px-4 py-8 text-[#172B42]">
      <form onSubmit={submit} className="mx-auto w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-5">
        <BrandMark subtitle="안전을 긋다, 원칙을 세우다." />
        <h1 className="mt-4 text-xl font-black">회원가입</h1>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setKind('staff')} className={`h-11 rounded-full text-sm font-bold ${kind === 'staff' ? 'bg-[#15803D] text-white' : 'border'}`}>직원</button>
          <button type="button" onClick={() => setKind('daily')} className={`h-11 rounded-full text-sm font-bold ${kind === 'daily' ? 'bg-[#15803D] text-white' : 'border'}`}>일용직</button>
        </div>
        {field('name', '이름', 'text', 'name')}
        {field('accountId', '아이디', 'text', 'username')}
        {field('password', '비밀번호', 'password', 'new-password')}
        {field('passwordConfirm', '비밀번호 확인', 'password', 'new-password')}
        {field('phone', '연락처', 'tel', 'tel')}
        {field('address', '주소', 'text', 'street-address')}
        {field('bankName', '은행명')}
        {field('accountNumber', '계좌번호')}
        {field('accountHolder', '예금주', 'text', 'name')}
        {kind === 'staff' && field('signupCode', '직원 가입코드')}
        {message && <p className="mt-3 text-sm font-bold text-[#92400E]">{message}</p>}
        <button type="submit" disabled={pending} className="mt-4 h-12 w-full rounded-full bg-[#15803D] text-sm font-black text-white disabled:opacity-60">
          {pending ? '처리 중' : '가입하기'}
        </button>
        {!pending && message.includes('못했습니다') && (
          <button type="submit" className="mt-2 h-11 w-full rounded-full border text-sm font-bold">다시 시도</button>
        )}
        <Link href="/admin/login" className="mt-3 block text-center text-xs font-bold text-[#475569]">로그인으로 돌아가기</Link>
      </form>
    </main>
  );
}
