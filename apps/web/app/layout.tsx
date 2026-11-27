import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI-BOS Founder Command Centre',
  description: 'Private headquarters software. Founder access only.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <header className="topbar">
          <a href="/businesses" className="brand">
            <img src="/mark.svg" alt="" width={28} height={28} />
            <span>AI-BOS</span>
            <small>Founder Command Centre</small>
          </a>
          <span className="env-note">Private · Phase 2 · Times in IST</span>
        </header>
        <main className="page">{children}</main>
      </body>
    </html>
  );
}
