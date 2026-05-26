import './globals.css'
import type { Metadata } from 'next'
import Script from 'next/script'

// 메타데이터 설정 (여기서 네이버 인증을 처리합니다)
export const metadata: Metadata = {
  title: '사이트 제목', // 적절한 제목으로 변경하세요
  description: '사이트 설명',
  other: {
    'naver-site-verification': 'bd01c431a9e96539f3aeec9a87f282c9b60c3686',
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
        
        {/* 인스타그램 위젯 스크립트 */}
        <Script 
          src="https://services.behold.so/link/kMTxH" 
          strategy="lazyOnload" 
        />
      </body>
    </html>
  )
}