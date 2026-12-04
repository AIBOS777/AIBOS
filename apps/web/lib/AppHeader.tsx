'use client';

// Top bar: brand, who is logged in, theme toggle, log out, and the main navigation.
// On the login pages only the brand and the theme toggle are shown.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CurrentUser } from '@aibos/shared';
import { api } from './api';

const NAV: Array<{ href: string; label: string; short?: string }> = [
  { href: '/', label: 'Home' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/tasks', label: 'Tasks' },
  { href: '/approvals', label: 'Approvals' },
  { href: '/ai', label: 'AI Gateway', short: 'AI' },
];

const THEME_KEY = 'aibos-theme';

function currentTheme(): 'light' | 'dark' {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark' | null>(null);
  useEffect(() => setTheme(currentTheme()), []);
  function toggle() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    setTheme(next);
  }
  return (
    <button type="button" className="secondary small" onClick={toggle} aria-pressed={theme === 'dark'} title="Switch between light and dark theme (remembered in this browser only)">
      {theme === 'dark' ? 'Dark theme: on' : 'Dark theme: off'}
    </button>
  );
}

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/portfolio') return pathname === '/portfolio' || pathname.startsWith('/businesses');
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppHeader() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const onLogin = pathname.startsWith('/login');
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    if (onLogin) {
      setUser(null);
      return;
    }
    api<CurrentUser>('/auth/me').then(setUser).catch(() => setUser(null));
  }, [onLogin]);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
    router.replace('/login');
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <Link href={onLogin ? '/login' : '/'} className="brand">
          <img src="/mark.svg" alt="" width={28} height={28} />
          <span>AI-BOS</span>
          <small>Founder Command Centre</small>
        </Link>
        <div className="topbar-right">
          <span className="env-note">Private · Times in IST · INR</span>
          {user && (
            <span className="user-name">
              {user.displayName}
              {user.isFounder ? ' (founder)' : ''}
            </span>
          )}
          <ThemeToggle />
          {user && (
            <button type="button" className="secondary small" onClick={logout}>Log out</button>
          )}
        </div>
      </header>
      {!onLogin && (
        <nav className="mainnav" aria-label="Main">
          <ul>
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} aria-current={isActive(pathname, n.href) ? 'page' : undefined}>
                  {n.short ? (
                    <>
                      <span className="nav-long">{n.label}</span>
                      <span className="nav-short" aria-hidden="true">{n.short}</span>
                      <span className="sr-only nav-short-sr">{n.label}</span>
                    </>
                  ) : (
                    n.label
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
