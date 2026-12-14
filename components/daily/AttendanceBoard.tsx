'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import BrandMark from '@/components/admin/BrandMark';
import { formatKoreaTime, koreaDateKey, SHIFT_STATUS_LABEL, type ShiftStatus } from '@/lib/admin/dailyRules';

interface Shift {
  status: ShiftStatus;
  clockInAt: string;
  clockOutAt: string | null;
  elapsedLabel: string;
  attention: string[];
}

export default function AttendanceBoard() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [shift, setShift] = useState<Shift | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const today = koreaDateKey(new Date());

  const load = async () => {
    const response = await fetch('/api/daily/attendance');
    const data = await response.json();
    if (response.status === 401) {
      router.replace('/admin/login');
      return;
    }
    if (!response.ok) {
      setError(data.error ?? '출퇴근 상태를 불러오지 못했습니다.');
      return;
    }
    setName(data.name ?? '');
    setShift(data.shift);
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/daily/attendance')
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (response.status === 401) {
          router.replace('/admin/login');
          return;
        }
        if (!response.ok) {
          setError(data.error ?? '출퇴근 상태를 불러오지 못했습니다.');
          return;
        }
        setName(data.name ?? '');
        setShift(data.shift);
      })
      .catch(() => {
        if (!cancelled) setError('출퇴근 상태를 불러오지 못했습니다.');
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const punch = async (action: 'in' | 'out') => {
    setPending(true);
    setError('');
    const position = await readPosition();
    const response = await fetch('/api/daily/attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...position }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setError(data.error ?? '출퇴근을 기록하지 못했습니다.');
      await load();
      return;
    }
    setShift(data.shift);
  };

  const logout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.replace('/admin/login');
  };

  const working = shift?.status === 'working';
  const canIn = !shift;
  const done = Boolean(shift) && !working;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <BrandMark subtitle="이응도로안전" />
        <button type="button" onClick={logout} className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold">로그아웃</button>
      </header>
      <p className="mt-3 text-sm font-black">{today} · {name}</p>
      <section className="mt-3 rounded-2xl border border-[#E2E8F0] bg-white p-3">
        <p className="text-sm font-black">{shift ? SHIFT_STATUS_LABEL[shift.status] : '출근 전'}</p>
        <p className="mt-2 text-sm">출근 {shift ? formatKoreaTime(shift.clockInAt) : '-'}</p>
        <p className="text-sm">퇴근 {shift?.clockOutAt ? formatKoreaTime(shift.clockOutAt) : '-'}</p>
        {shift?.elapsedLabel && <p className="mt-1 text-xs text-[#475569]">경과 {shift.elapsedLabel} · 휴게 미차감 · 유급시간 아님</p>}
        {done && <p className="mt-2 text-sm font-bold text-[#15803D]">출퇴근 체크 완료</p>}
      </section>
      <div className="mt-3 grid grid-cols-1 gap-2">
        <button
          type="button"
          disabled={pending || !canIn}
          onClick={() => punch('in')}
          className="min-h-16 rounded-2xl bg-[#15803D] text-lg font-black text-white disabled:bg-[#E2E8F0] disabled:text-[#64748B]"
        >
          출근 체크
        </button>
        <button
          type="button"
          disabled={pending || !working}
          onClick={() => punch('out')}
          className="min-h-16 rounded-2xl bg-[#172B42] text-lg font-black text-white disabled:bg-[#E2E8F0] disabled:text-[#64748B]"
        >
          퇴근 체크
        </button>
      </div>
      {error && <p className="mt-3 text-sm font-bold text-[#92400E]">{error}</p>}
      <p className="mt-3 text-xs leading-relaxed text-[#475569]">
        위치는 버튼을 누를 때만 측정합니다. 실패해도 출퇴근은 기록되고, 대표와 경리에게 확인 필요로 표시됩니다. 지속 추적은 하지 않습니다. 보관기간은 법적 검토 중입니다.
      </p>
      <div className="mt-3 flex gap-2">
        <Link href="/daily/history" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-bold">근무기록</Link>
        <Link href="/daily/password" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-bold">비밀번호</Link>
      </div>
    </main>
  );
}

function readPosition(): Promise<{ latitude: number | null; longitude: number | null; accuracy: number | null; location: 'ok' | 'failed' | 'denied' }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({ latitude: null, longitude: null, accuracy: null, location: 'failed' });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        location: 'ok',
      }),
      (error) => resolve({
        latitude: null,
        longitude: null,
        accuracy: null,
        location: error.code === 1 ? 'denied' : 'failed',
      }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    );
  });
}
