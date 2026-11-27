import type { NextConfig } from 'next';

// The browser only ever talks to this Next.js server. Requests to /api/* are forwarded
// to the AI-BOS API (default http://127.0.0.1:4000), so the session cookie stays
// same-origin, HttpOnly and SameSite=Strict.
const apiUrl = process.env.AIBOS_API_URL ?? 'http://127.0.0.1:4000';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@aibos/shared'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/:path*` }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
