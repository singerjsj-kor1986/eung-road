'use client';

import Link from 'next/link';
import { loadApprovalCounts } from '@/components/admin/approvalCounts';
import { useEffect, useState } from 'react';

interface Person {
  id: string;
  kind: 'staff' | 'daily';
  account_id: string;
  display_name: string;
  status: string;
  phone: string;
  address: string;
  bank_name: string;
  account_holder: string;
  account_last4: string;
  resident_last: string;
  hire_date: string | null;
  leave_date: string | null;
  access_level?: string;
}

export default function PersonnelDesk() {
  const [people, setPeople] = useState<Person[]>([]);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [revealed, setRevealed] = useState('');
  const [section, setSection] = useState<'home' | 'roster' | 'left'>('home');
  const [counts, setCounts] = useState({ pending: 0, review: 0, older: 0 });

  const load = async () => {
    const response = await fetch('/api/admin/personnel');
    const data = await response.json();
    if (!response.ok) {
      setMessage(data.error ?? '인사 정보를 불러오지 못했습니다.');
      return;
    }
    setPeople(data.people ?? []);
    setMessage('');
  };

  useEffect(() => {
    let active = true;
    loadApprovalCounts(false).then((data) => {
      if (active && data) setCounts(data);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (section === 'home') return;
    let active = true;
    fetch('/api/admin/personnel').then((response) => response.json()).then((data) => {
      if (!active) return;
      if (data.error) setMessage(data.error);
      else setPeople(data.people ?? []);
    }).catch(() => {
      if (active) setMessage('인사 정보를 불러오지 못했습니다.');
    });
    return () => {
      active = false;
    };
  }, [section]);

  const employment = async (person: Person, active: boolean) => {
    const reason = window.prompt(active ? '재입사 사유' : '퇴사 사유');
    if (!reason || reason.trim().length < 2) return;
    setPending(true);
    const response = await fetch('/api/admin/personnel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'employment', kind: person.kind, id: person.id, active, reason: reason.trim() }),
    });
    const data = await response.json();
    setPending(false);
    setMessage(response.ok ? (active ? '계정을 다시 사용하도록 했습니다.' : '퇴사 처리하고 로그인 세션을 끊었습니다.') : (data.error ?? '처리하지 못했습니다.'));
    if (response.ok) await load();
  };

  const reveal = async (person: Person) => {
    const password = window.prompt('본인 비밀번호를 다시 입력하세요');
    if (!password) return;
    setPending(true);
    setRevealed('');
    const response = await fetch('/api/admin/personnel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reveal', kind: person.kind, id: person.id, field: 'account', password }),
    });
    const data = await response.json();
    setPending(false);
    if (!response.ok) {
      setMessage(data.error ?? '계좌번호를 확인하지 못했습니다.');
      return;
    }
    setRevealed(`${person.display_name} 계좌 ${data.value}`);
    window.setTimeout(() => setRevealed(''), 20000);
  };

  const activePeople = people.filter((person) => !person.leave_date);
  const leftPeople = people.filter((person) => person.leave_date);
  const shown = section === 'left' ? leftPeople : activePeople;
  const alertCount = counts.pending + counts.review;

  return (
    <div className="space-y-3">
      {section === 'home' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setSection('roster')} className="min-h-24 rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left"><span className="block text-lg font-black">재직자 명단</span><span className="text-xs text-[#64748B]">직원과 일용직</span></button>
          <Link href="/admin/daily?tab=approve" className="min-h-24 rounded-2xl border border-[#E2E8F0] bg-white p-4"><span className="block text-lg font-black">일용직 근무승인 {alertCount > 0 ? <b className="text-[#B91C1C]">{alertCount}</b> : null}</span><span className="text-xs text-[#64748B]">금일 {counts.pending} · 이전 {counts.older} · 확인 필요 {counts.review}</span></Link>
          <Link href="/admin/daily?tab=month" className="min-h-24 rounded-2xl border border-[#E2E8F0] bg-white p-4"><span className="block text-lg font-black">월별 근무현황</span><span className="text-xs text-[#64748B]">승인된 근무만 확정 집계</span></Link>
          <button type="button" onClick={() => setSection('left')} className="min-h-24 rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left"><span className="block text-lg font-black">퇴사자 관리</span><span className="text-xs text-[#64748B]">퇴사와 계정 삭제는 다릅니다</span></button>
        </div>
      )}
      {section !== 'home' && <button type="button" onClick={() => setSection('home')} className="text-xs font-bold text-[#15803D]">인사 처음으로</button>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-black">인사관리</h1>
        <div className="flex gap-2 text-xs font-bold">
          <Link href="/admin/daily" className="rounded-full border px-3 py-2">근무승인</Link>
          <Link href="/admin/daily" className="rounded-full border px-3 py-2">월별 근무현황</Link>
        </div>
      </div>
      <p className="text-xs text-[#64748B]">주민등록번호는 가입 때 받지 않습니다. 계좌번호 원문은 재인증 뒤에만 잠시 표시하며 근무대장에는 넣지 않습니다.</p>
      {message && <p className="text-sm font-bold">{message}</p>}
      {revealed && <p className="text-sm font-bold text-[#15803D]">{revealed}</p>}
      <div className="admin-scroll hidden lg:block">
        <table className="admin-table">
          <thead>
            <tr>
              <th>구분</th><th>이름</th><th>아이디</th><th>연락처</th><th>상태</th><th>입사</th><th>퇴사</th><th>계좌 끝자리</th><th>관리</th>
            </tr>
          </thead>
          <tbody>
            {(section === 'home' ? [] : shown).map((person) => (
              <tr key={`${person.kind}-${person.id}`}>
                <td>{person.kind === 'staff' ? (person.access_level === 'admin' ? '경리' : '직원') : '일용직'}</td>
                <td>{person.display_name}</td>
                <td>{person.account_id}</td>
                <td>{person.phone}</td>
                <td>{person.status === 'active' ? '재직' : person.status === 'pending' ? '권한 대기' : '중지'}</td>
                <td>{person.hire_date ?? ''}</td>
                <td>{person.leave_date ?? ''}</td>
                <td>{person.account_last4 ? `****${person.account_last4}` : ''}</td>
                <td className="space-x-2">
                  <button type="button" disabled={pending} className="font-bold text-[#15803D]" onClick={() => void reveal(person)}>계좌 확인</button>
                  <button type="button" disabled={pending} className="font-bold" onClick={() => void employment(person, person.status !== 'active')}>
                    {person.status === 'active' ? '퇴사' : '재입사'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 lg:hidden">
        {(section === 'home' ? [] : shown).map((person) => (
          <li key={`${person.kind}-${person.id}`} className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
            <p className="font-black">{person.display_name}</p>
            <p className="text-xs text-[#64748B]">{person.account_id} · {person.phone} · {person.status === 'active' ? '재직' : '중지'}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={pending} className="h-11 flex-1 rounded-full border text-xs font-bold" onClick={() => void reveal(person)}>계좌 확인</button>
              <button type="button" disabled={pending} className="h-11 flex-1 rounded-full bg-[#15803D] text-xs font-black text-white" onClick={() => void employment(person, person.status !== 'active')}>
                {pending ? '처리 중' : person.status === 'active' ? '퇴사' : '재입사'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
