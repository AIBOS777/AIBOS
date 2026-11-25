'use client';

// Step 2 of 2: the 6-digit code from the authenticator app (or a one-time recovery code).

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../../lib/api';

export default function MfaPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/mfa', { method: 'POST', body: { code } });
      router.push('/businesses');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'invalid_session' || err.code === 'rate_limited')) {
        setError(`${err.message} Returning to login…`);
        setTimeout(() => router.push('/login'), 2000);
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not reach AI-BOS.');
      }
    } finally {
      setBusy(false);
      setCode('');
    }
  }

  return (
    <div className="card narrow">
      <h1>Authenticator code</h1>
      <p className="muted">Step 2 of 2: type the 6-digit code shown in your authenticator app for AI-BOS.</p>
      <form onSubmit={onSubmit}>
        <label htmlFor="code">Code</label>
        <input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Log in'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <p className="muted" style={{ marginTop: '1rem', fontSize: '0.85rem' }}>
        Lost your phone? Type one of your saved recovery codes instead (each works once).
      </p>
    </div>
  );
}
