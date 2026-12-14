'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatKoreaTime, SHIFT_STATUS_LABEL, type ShiftStatus } from '@/lib/admin/dailyRules';

interface Row {
  id: string;
  workDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  status: ShiftStatus;
  elapsedLabel: string;
  attention: string[];
  rejectionReason: string;
}

export default function OwnHistory() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/daily/history')
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) setError(data.error ?? '근무기록을 불러오지 못했습니다.');
        else setRows(data.shifts ?? []);
      })
      .catch(() => {
        if (!cancelled) setError('근무기록을 불러오지 못했습니다.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="mx-auto w-full max-w-lg px-3 py-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-black">내 근무기록</h1>
        <Link href="/daily" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold">출퇴근</Link>
      </div>
      {error && <p className="mt-3 text-sm font-bold text-[#92400E]">{error}</p>}
      <div className="mt-3 space-y-2">
        {rows.map((row) => (
          <article key={row.id} className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm">
            <p className="font-black">{row.workDate} · {SHIFT_STATUS_LABEL[row.status]}</p>
            <p>출근 {formatKoreaTime(row.clockInAt)} · 퇴근 {row.clockOutAt ? formatKoreaTime(row.clockOutAt) : '-'}</p>
            {row.elapsedLabel && <p className="text-xs text-[#475569]">경과 {row.elapsedLabel} · 휴게 미차감 · 유급시간 아님</p>}
            {row.rejectionReason && <p className="text-xs font-bold text-[#92400E]">반려 사유 {row.rejectionReason}</p>}
          </article>
        ))}
        {rows.length === 0 && !error && <p className="text-sm text-[#475569]">기록이 없습니다.</p>}
      </div>
    </main>
  );
}
