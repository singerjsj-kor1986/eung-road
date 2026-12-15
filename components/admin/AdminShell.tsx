'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AdminRole } from '@/lib/admin/actor';
import BrandMark from '@/components/admin/BrandMark';
import { loadApprovalCounts, subscribeApprovalCounts } from '@/components/admin/approvalCounts';

const FIELD_NAV = [
  { href: '/admin', label: '일정', short: '일정', icon: 'cal' },
  { href: '/admin/jobs', label: '현장등록', short: '등록', icon: 'plus' },
  { href: '/admin/lookup', label: '현장조회', short: '조회', icon: 'list' },
];

const MANAGER_NAV = [
  ...FIELD_NAV,
  { href: '/admin/billing', label: '대금관리', short: '대금', icon: 'won' },
  { href: '/admin/daily', label: '일용직 관리', short: '근무', icon: 'people' },
  { href: '/admin/personnel', label: '인사관리', short: '인사', icon: 'people' },
  { href: '/admin/account', label: '권한관리', short: '권한', icon: 'key' },
];

const MOBILE_MANAGER_NAV = [
  ...FIELD_NAV,
  { href: '/admin/billing', label: '대금관리', short: '대금', icon: 'won' },
  { href: '/admin/personnel', label: '인사관리', short: '인사', icon: 'people' },
  { href: '/admin/account', label: '권한관리', short: '권한', icon: 'key' },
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
  const [collapsed, setCollapsed] = useState(false);
  const [approvalCount, setApprovalCount] = useState(0);
  const desktopNav = role === 'employee' || role === 'daily' ? FIELD_NAV : MANAGER_NAV;
  const mobileNav = role === 'employee' || role === 'daily' ? FIELD_NAV : MOBILE_MANAGER_NAV;

  useEffect(() => {
    setCollapsed(window.localStorage.getItem('field-admin-sidebar') === '1');
  }, []);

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
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, 60000);
    window.addEventListener('focus', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [router, role]);

  useEffect(() => {
    if (role !== 'owner' && role !== 'bookkeeper') return;
    const unsubscribe = subscribeApprovalCounts((counts) => setApprovalCount(counts.total));
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      void loadApprovalCounts(false);
    };
    void loadApprovalCounts(true);
    const timer = window.setInterval(load, 120000);
    window.addEventListener('focus', load);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [role]);

  useEffect(() => {
    if (role !== 'owner' && role !== 'bookkeeper') return;
    if (pathname !== '/admin/personnel' && pathname !== '/admin/daily') return;
    void loadApprovalCounts(true);
  }, [role, pathname]);

  const logout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.replace('/admin/login');
    router.refresh();
  };

  const toggleSidebar = () => {
    setCollapsed((value) => {
      window.localStorage.setItem('field-admin-sidebar', value ? '0' : '1');
      return !value;
    });
  };

  const itemActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`));
  const fieldPage = pathname === '/admin' || ['/admin/jobs', '/admin/lookup', '/admin/photos', '/admin/schedule'].some((href) => pathname === href || pathname.startsWith(`${href}/`));

  return (
    <div className="field-admin min-h-screen bg-[#F4F6F8] text-[#172B42] lg:flex">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[#E2E8F0] bg-white lg:flex ${collapsed ? 'w-16' : 'w-56'}`}>
        <div className="border-b border-[#E2E8F0] px-3 py-3">
          {collapsed ? <p className="text-center text-xs font-black text-[#15803D]">이응</p> : <BrandMark subtitle={`${displayName} · ${detail}`} />}
        </div>
        <nav className="flex flex-1 flex-col gap-1 p-2">
          {desktopNav.map((item) => {
            const active = itemActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-bold ${active ? 'bg-[#F0FDF4] text-[#15803D]' : 'text-[#475569] hover:bg-[#F8FAFC]'} ${collapsed ? 'justify-center px-1 text-center text-[11px]' : ''}`}
              >
                {collapsed ? item.label.slice(0, 2) : item.label}
                {item.href === '/admin/personnel' && approvalCount > 0 ? <span className="ml-1 rounded-full bg-[#B91C1C] px-1.5 text-[11px] text-white">{approvalCount}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="space-y-1 border-t border-[#E2E8F0] p-2">
          <button type="button" onClick={toggleSidebar} className="w-full rounded-lg border border-[#E2E8F0] px-2 py-2 text-xs font-bold">
            {collapsed ? '펼치기' : '접기'}
          </button>
          {role === 'employee' && (
            <Link href="/admin/password" className="block rounded-lg border border-[#E2E8F0] px-2 py-2 text-center text-xs font-bold">비밀번호</Link>
          )}
          <button type="button" onClick={logout} className="w-full rounded-lg border border-[#E2E8F0] px-2 py-2 text-xs font-bold">로그아웃</button>
        </div>
      </aside>

      <div className={`min-w-0 flex-1 ${collapsed ? 'lg:pl-16' : 'lg:pl-56'}`}>
        <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white px-3 py-2 lg:hidden">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
            <BrandMark subtitle={`${displayName} · ${detail}`} />
            <div className="flex shrink-0 items-center gap-1">
              {role === 'employee' && (
                <Link href="/admin/password" className="rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#172B42]">비밀번호</Link>
              )}
              <button type="button" onClick={logout} className="shrink-0 rounded-full border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-[#172B42]">로그아웃</button>
            </div>
          </div>
        </header>

        <main data-layout={fieldPage ? 'field' : 'desk'} className="field-admin-main mx-auto w-full max-w-lg px-3 pt-3 lg:max-w-none lg:px-5 lg:pt-4">{children}</main>

        <nav className="field-admin-nav fixed inset-x-0 bottom-0 z-20 border-t border-[#E2E8F0] bg-white lg:hidden" aria-label="관리 메뉴">
          <div className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${mobileNav.length}, minmax(0, 1fr))` }}>
            {mobileNav.map((item) => {
              const active = itemActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex min-h-16 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-0.5 text-[13px] font-bold leading-none ${active ? 'bg-[#F0FDF4] text-[#15803D]' : 'text-[#475569]'}`}
                >
                  <NavIcon name={item.icon} />
                  {item.short}
                  {item.href === '/admin/personnel' && approvalCount > 0 ? <span className="rounded-full bg-[#B91C1C] px-1 text-[10px] text-white">{approvalCount}</span> : null}
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

function NavIcon({ name }: { name: string }) {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true as const };
  if (name === 'plus') return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === 'list') return <svg {...common}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>;
  if (name === 'won') return <svg {...common}><path d="M6 6l6 8 6-8M6 12h12M8 18h8" /></svg>;
  if (name === 'people') return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 8v6M17 11h6" /></svg>;
  if (name === 'key') return <svg {...common}><circle cx="8" cy="15" r="4" /><path d="M11 13l9-9 2 2-3 1-1 3-3 1" /></svg>;
  return <svg {...common}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></svg>;
}
