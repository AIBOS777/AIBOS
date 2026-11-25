'use client';

// Step 1 of 2: email + password. There is no "sign up" link: AI-BOS is founder-only.

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/login', { method: 'POST', body: { email, password } });
      setPassword('');
      router.push('/login/mfa');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach AI-BOS. Is the API running?');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card narrow">
      <h1>Founder login</h1>
      <p className="muted">Step 1 of 2: password. Step 2 asks for the code from your authenticator app.</p>
      <form onSubmit={onSubmit}>
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
