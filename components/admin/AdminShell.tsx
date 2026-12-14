'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AdminRole } from '@/lib/admin/actor';
import BrandMark from '@/components/admin/BrandMark';

const FIELD_NAV = [
  { href: '/admin', label: '일정' },
  { href: '/admin/jobs', label: '현장등록' },
  { href: '/admin/lookup', label: '현장조회' },
];

const MANAGER_NAV = [
  ...FIELD_NAV,
  { href: '/admin/billing', label: '대금관리' },
  { href: '/admin/daily', label: '일용직' },
  { href: '/admin/account', label: '계정' },
];

export default function AdminShell({
  name,
  detail,
  role,
  children,
}: {
  name: string;
  detail: string;
  role: AdminRole;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(name);
  const nav = role === 'employee' || role === 'daily' ? FIELD_NAV : MANAGER_NAV;

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      const response = await fetch('/api/admin/session');
      if (stopped) return;
      if (response.status === 401) {
        router.replace('/admin/login');
        router.refresh();
        return;
      }
      if (!response.ok) return;
      const data = (await response.json()) as { name?: string; role?: string };
      if (data.name) setDisplayName(data.name);
      if (data.role && data.role !== role) router.refresh();
    };
    const timer = window.setInterval(check, 20000);
    window.addEventListener('focus', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [router, role]);

  const logout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.replace('/admin/login');
    router.refresh();
  };

  return (
    <div className="field-admin min-h-screen bg-[#F4F6F8] text-[#172B42]">
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white px-3 py-2">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <BrandMark subtitle={`${displayName} · ${detail}`} />
          <div className="flex shrink-0 items-center gap-1">
            {role === 'employee' && (
              <Link href="/admin/password" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#172B42]">
                비밀번호
              </Link>
            )}
          <button
            type="button"
            onClick={logout}
            className="shrink-0 rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#172B42]"
          >
            로그아웃
          </button>
          </div>
        </div>
      </header>

      <main className="field-admin-main mx-auto w-full max-w-lg px-3 pt-3">{children}</main>

      <nav className="field-admin-nav fixed inset-x-0 bottom-0 z-20 border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map((item) => {
            const active = item.href === '/admin' ? pathname === '/admin' : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-0.5 py-2 text-center text-[10px] font-black leading-tight tracking-tight ${
                  active ? 'text-[#15803D]' : 'text-[#64748B]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
