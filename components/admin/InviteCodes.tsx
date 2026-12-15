'use client';

import { useEffect, useState } from 'react';

interface CodeRow {
  id: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export default function InviteCodes() {
  const [days, setDays] = useState(7);
  const [codes, setCodes] = useState<CodeRow[]>([]);
  const [issued, setIssued] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  const load = async () => {
    const response = await fetch('/api/admin/signup-codes');
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '가입코드를 불러오지 못했습니다.');
      return;
    }
    setCodes(data.codes ?? []);
  };

  useEffect(() => {
    let active = true;
    fetch('/api/admin/signup-codes').then((response) => response.json()).then((data) => {
      if (active && data.codes) setCodes(data.codes);
      if (active && data.error) setMessage(data.error);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const issue = async () => {
    setPending(true);
    setIssued('');
    const response = await fetch('/api/admin/signup-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setMessage(data.error ?? '가입코드를 발급하지 못했습니다.');
      return;
    }
    setIssued(data.code ?? '');
    setMessage('코드를 발급했습니다. 이 화면을 벗어나면 코드 원문은 다시 볼 수 없습니다.');
    await load();
  };

  const revoke = async (id: string) => {
    setPending(true);
    const response = await fetch('/api/admin/signup-codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', id }),
    });
    const data = await response.json();
    setPending(false);
    setMessage(response.ok ? '가입코드를 취소했습니다.' : (data.error ?? '취소하지 못했습니다.'));
    if (response.ok) await load();
  };

  return (
    <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4">
      <h2 className="text-lg font-black">직원 가입코드</h2>
      <p className="mt-1 text-xs text-[#64748B]">코드는 한 번만 사용할 수 있습니다. 일용직은 코드 없이 가입합니다.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="유효기간" value={days} onChange={(event) => setDays(Number(event.target.value))} className="h-11 rounded-xl border px-3 text-sm">
          {[1, 3, 7, 14, 30].map((day) => <option key={day} value={day}>{day}일</option>)}
        </select>
        <button type="button" disabled={pending} onClick={() => void issue()} className="h-11 rounded-full bg-[#15803D] px-4 text-sm font-black text-white disabled:opacity-60">
          {pending ? '처리 중' : '발급'}
        </button>
      </div>
      {issued && <p className="mt-3 text-lg font-black tracking-widest text-[#15803D]">{issued}</p>}
      {message && <p className="mt-2 text-sm font-bold">{message}</p>}
      <ul className="mt-3 space-y-2">
        {codes.map((code) => (
          <li key={code.id} className="flex items-center justify-between gap-2 text-xs">
            <span>{new Date(code.expiresAt).toLocaleDateString('ko-KR')}까지 · {code.usedAt ? '사용됨' : code.revokedAt ? '취소됨' : '사용 가능'}</span>
            {!code.usedAt && !code.revokedAt && <button type="button" disabled={pending} className="font-bold text-[#B91C1C]" onClick={() => void revoke(code.id)}>취소</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
