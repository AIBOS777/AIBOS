// Tiny helper for calling the AI-BOS API from the browser.
// - Always same-origin (/api/...), so the HttpOnly session cookie is sent automatically.
// - Adds the anti-CSRF header the API requires on every change.

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'x-aibos-csrf': '1',
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    const code = typeof data.error === 'string' ? data.error : 'error';
    const message = typeof data.message === 'string' ? data.message : `Request failed (${res.status})`;
    throw new ApiError(res.status, code, message);
  }
  return data as T;
}

/** Send the user to the login page when their session is missing or expired. */
export function isUnauthenticated(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}
