import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppHeader } from '../lib/AppHeader';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI-BOS Founder Command Centre',
  description: 'Private headquarters software. Founder access only.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light dark',
};

// Applies a theme the founder picked earlier (stored in this browser only) before the first paint,
// so the page never flashes the wrong theme. Without a stored choice the device setting is used.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('aibos-theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <AppHeader />
        <main className="page" id="main">{children}</main>
      </body>
    </html>
  );
}
