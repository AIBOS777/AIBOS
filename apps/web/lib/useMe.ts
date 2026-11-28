'use client';

// The logged-in user (from /api/auth/me). Pages use it to show founder-only controls.
// The API still checks every permission on every request; this only hides buttons.

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CurrentUser } from '@aibos/shared';
import { api, isUnauthenticated } from './api';

export function useMe(): CurrentUser | null {
  const router = useRouter();
  const [me, setMe] = useState<CurrentUser | null>(null);
  useEffect(() => {
    api<CurrentUser>('/auth/me')
      .then(setMe)
      .catch((err) => {
        if (isUnauthenticated(err)) router.replace('/login');
      });
  }, [router]);
  return me;
}

export function can(me: CurrentUser | null, permission: string): boolean {
  return !!me && me.permissions.includes(permission);
}
