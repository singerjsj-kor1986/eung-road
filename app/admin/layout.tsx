import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '이응도로안전 현장관리',
  applicationName: '이응도로안전 현장관리',
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
