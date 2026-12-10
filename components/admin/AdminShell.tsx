'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

const NAV = [
  { href: '/admin', label: '오늘' },
  { href: '/admin/jobs', label: '현장' },
  { href: '/admin/schedule', label: '일정' },
  { href: '/admin/photos', label: '사진' },
  { href: '/admin/completed', label: '완료' },
];

export default function AdminShell({
  email,
  children,
}: {
  email: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const logout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.replace('/admin/login');
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0F172A]/95 backdrop-blur px-4 py-3">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black tracking-[0.35em] text-[#22C55E]">FIELD ADMIN</p>
            <h1 className="truncate text-base font-black">이응도로안전 현장관리</h1>
          </div>
          <button
            type="button"
            onClick={logout}
            className="shrink-0 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-white/70"
          >
            로그아웃
          </button>
        </div>
        <p className="mx-auto mt-1 max-w-lg truncate text-[11px] text-white/35">{email}</p>
      </header>

      <main className="mx-auto w-full max-w-lg px-4 pb-28 pt-4">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-[#020617]/95 backdrop-blur">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`py-3 text-center text-[12px] font-black ${
                  active ? 'text-[#22C55E]' : 'text-white/45'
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
