import type { ReactNode } from 'react';

export const metadata = {
  title: 'IQ CarPlay — لوحة التحكم',
  description: 'SMART AUTOMOTIVE EXPERIENCE — كلشي تحتاجه بطريقك',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, background: '#0b0f17', color: '#e6edf7', fontFamily: 'system-ui, sans-serif' }}>
        {children}
      </body>
    </html>
  );
}
