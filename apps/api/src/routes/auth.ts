// Login (password), MFA, logout and "who am I".
// There is NO signup / register route, on purpose (D-01: founder-only private HQ).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AuthService } from '@aibos/auth';
import type { CurrentUser } from '@aibos/shared';

const LoginBody = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(256),
});

const MfaBody = z.object({
  code: z.string().trim().min(6).max(32),
});

export interface AuthRouteOptions {
  auth: AuthService;
  cookieName: string;
  cookieSecure: boolean;
  sessionHours: number;
  pendingMinutes: number;
}

export async function authRoutes(app: FastifyInstance, opts: AuthRouteOptions): Promise<void> {
  const setCookie = (reply: FastifyReply, token: string, maxAgeSeconds: number) =>
    reply.setCookie(opts.cookieName, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: opts.cookieSecure,
      path: '/',
      maxAge: maxAgeSeconds,
    });

  const ctxOf = (req: { ip: string; id: string; headers: Record<string, unknown> }) => ({
    ip: req.ip,
    requestId: req.id,
    userAgent: typeof req.headers['user-agent'] === 'string' ? (req.headers['user-agent'] as string) : null,
  });

  app.post('/auth/login', { config: { access: 'public' } }, async (request, reply) => {
    const body = LoginBody.parse(request.body);
    const result = await opts.auth.login(body.email, body.password, ctxOf(request));
    if (!result.ok) {
      // Same message for unknown email and wrong password, so nobody can probe which emails exist.
      if (result.reason === 'locked') {
        return reply.code(423).send({ error: 'locked', message: 'Too many failed attempts. Try again later.' });
      }
      if (result.reason === 'rate_limited') {
        return reply.code(429).send({ error: 'rate_limited', message: 'Too many attempts. Try again later.' });
      }
      return reply.code(401).send({ error: 'invalid_credentials', message: 'Email or password is wrong.' });
    }
    setCookie(reply, result.pendingToken, opts.pendingMinutes * 60);
    return { next: 'mfa' };
  });

  app.post('/auth/mfa', { config: { access: 'public' } }, async (request, reply) => {
    const body = MfaBody.parse(request.body);
    const pending = request.cookies[opts.cookieName];
    if (!pending) return reply.code(401).send({ error: 'invalid_session', message: 'Start again from the login page.' });
    const result = await opts.auth.verifyMfa(pending, body.code, ctxOf(request));
    if (!result.ok) {
      if (result.reason === 'rate_limited') {
        reply.clearCookie(opts.cookieName, { path: '/' });
        return reply.code(429).send({ error: 'rate_limited', message: 'Too many wrong codes. Log in again later.' });
      }
      if (result.reason === 'invalid_session') {
        return reply.code(401).send({ error: 'invalid_session', message: 'Start again from the login page.' });
      }
      return reply.code(401).send({ error: 'invalid_code', message: 'That code is not right.' });
    }
    setCookie(reply, result.sessionToken, opts.sessionHours * 3600);
    return { ok: true };
  });

  app.post('/auth/logout', { config: { access: 'public' } }, async (request, reply) => {
    await opts.auth.logout(request.cookies[opts.cookieName], ctxOf(request));
    reply.clearCookie(opts.cookieName, { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', { config: { access: 'session' } }, async (request): Promise<CurrentUser> => {
    const user = request.sessionUser!;
    const permissions = request.subject.kind === 'user' ? [...request.subject.permissions].sort() : [];
    return {
      id: user.userId,
      email: user.email,
      displayName: user.displayName,
      isFounder: user.isFounder,
      permissions,
    };
  });
}
