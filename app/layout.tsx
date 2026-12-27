import type { Metadata } from 'next';
import './globals.css';
import './performance-overrides.css';
import { SITE_URL } from './lib/site.ts';

const siteTitle = '역량검사 게임 연습 9종 | NINEFLOW LAB';
const siteDescription = '역량검사 전략게임 9종의 규칙을 익히고 반복해서 풀어 보는 무료 연습 사이트입니다. 개인이 만든 독립 사이트이고 JOBDA 공식 서비스나 실제 검사가 아닙니다.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: siteTitle,
  description: siteDescription,
  alternates: { canonical: '/' },
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    shortcut: '/icon.svg',
  },
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: '/',
    siteName: 'NINEFLOW LAB',
    type: 'website',
    locale: 'ko_KR',
    images: [{ url: '/og.png', width: 1729, height: 910, alt: 'NINEFLOW LAB 역량검사 전략게임 9종 연습' }],
  },
  twitter: { card: 'summary_large_image', images: ['/og.png'] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
