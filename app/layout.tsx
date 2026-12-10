import './globals.css'
import type { Metadata } from 'next'
import Script from 'next/script'

const siteUrl = 'https://주차장도색.com';
const shareTitle = '이응도로안전 | 견적문의';
const shareDescription = '전국 주차장 차선 도색 및 안전 시설물 설치 전문 업체입니다.';

// 메타데이터 설정: SEO와 검색 엔진 최적화를 위한 설정입니다.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: '이응도로안전 | 주차장 차선도색 및 안전시설물 설치 전문',
  description: '주차장도색, 차선도색, 융착식 도색, 카스토퍼 및 과속방지턱 등 안전시설물 설치 견적 문의 서비스입니다.',
  alternates: { canonical: '/' },
  
  // 검색 엔진이 참고하는 핵심 키워드들입니다.
  keywords: [
    '차선도색', 
    '주차장도색', 
    '융착식도색', 
    '융착식', 
    '안전시설물설치', 
    '주차선견적', 
    '과속방지턱설치', 
    '카스토퍼'
  ],

  // 카카오톡이나 페이스북 등 SNS에 공유될 때 보여지는 정보
  openGraph: {
    title: shareTitle,
    description: shareDescription,
    url: siteUrl,
    siteName: '이응도로안전',
    locale: 'ko_KR',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: shareTitle,
    description: shareDescription,
  },

  // 네이버 및 기타 서비스 인증
  other: {
    'naver-site-verification': 'bd01c431a9e96539f3aeec9a87f282c9b60c3686',
  },
  icons: {
    apple: '/apple-touch-icon.png',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ko">
      <body>
        {children}
        
        {/* 외부 위젯 스크립트 */}
        <Script 
          src="https://services.behold.so/link/kMTxH" 
          strategy="lazyOnload" 
        />
      </body>
    </html>
  )
}