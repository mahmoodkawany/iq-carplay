import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Toaster } from 'sonner';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/ibm-plex-mono/500.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'IQ CarPlay — لوحة التحكم', template: '%s — IQ CarPlay' },
  description: 'SMART AUTOMOTIVE EXPERIENCE — كلشي تحتاجه بطريقك',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#101418',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        {children}
        <Toaster
          dir="rtl"
          position="bottom-left"
          theme="dark"
          toastOptions={{
            style: { background: '#1d232b', border: '1px solid #262e38', color: '#e6ebf2', fontFamily: 'inherit' },
          }}
        />
      </body>
    </html>
  );
}
