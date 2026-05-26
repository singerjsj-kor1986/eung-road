import './globals.css'
import Script from 'next/script'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ko">
      <head>
        {/* 네이버 소유 확인 메타 태그 */}
        <meta name="naver-site-verification" content="bd01c431a9e96539f3aeec9a87f282c9b60c3686" />
      </head>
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