'use client';

// Shows who is logged in and a Log out button. Sends to /login if there is no session.

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CurrentUser } from '@aibos/shared';
import { api, isUnauthenticated } from './api';

export function SessionBar({ onUser }: { onUser?: (u: CurrentUser) => void }) {
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    api<CurrentUser>('/auth/me')
      .then((u) => {
        setUser(u);
        onUser?.(u);
      })
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  if (!user) return null;
  return (
    <div className="row" style={{ marginBottom: '1rem' }}>
      <span className="muted">
        Logged in as <strong>{user.displayName}</strong>
        {user.isFounder ? ' (founder)' : ''}
      </span>
      <button className="secondary" onClick={logout}>Log out</button>
    </div>
  );
}
