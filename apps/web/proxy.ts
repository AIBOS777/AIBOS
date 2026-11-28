// Server-side session check for the protected pages (Next.js 16 "proxy", formerly middleware).
//
// Without this, a logged-out visit to /businesses first rendered the page, which then called
// /api/auth/me and /api/lookups from the browser, got two 401s (logged as console errors) and only
// then redirected to /login. Here the check happens on the server before any page code runs:
//   - no session cookie                      -> redirect to /login (no API call at all)
//   - cookie present, API says 401 (expired,
//     revoked, or MFA not finished)          -> redirect to /login
//   - API unreachable                        -> redirect to /login (the login form explains)
// The browser therefore makes zero failed requests before login.
// This is a convenience redirect only: the API still enforces every permission on every request.

import { NextResponse, type NextRequest } from 'next/server';

const apiUrl = process.env.AIBOS_API_URL ?? 'http://127.0.0.1:4000';
const cookieName = process.env.SESSION_COOKIE_NAME ?? 'aibos_session';

function toLogin(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL('/login', request.url));
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get(cookieName)?.value;
  if (!token) return toLogin(request);

  try {
    const res = await fetch(`${apiUrl}/auth/me`, {
      headers: { cookie: `${cookieName}=${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return toLogin(request);
  } catch {
    return toLogin(request);
  }
  return NextResponse.next();
}

export const config = {
  // Every page that shows data. /login, /login/mfa and /api/* are not matched.
  matcher: ['/', '/portfolio', '/businesses/:path*', '/tasks/:path*', '/approvals/:path*', '/ai/:path*'],
};
