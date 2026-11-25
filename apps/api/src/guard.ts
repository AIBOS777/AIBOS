// The access guard: runs before EVERY request.
//
// Deny by default: a route must declare `config.access`, one of
//   'public'                 - no login needed (only health, login, mfa, logout)
//   'session'                - any fully logged-in user (password + MFA)
//   { permission: 'x.y.z' }  - logged-in user who holds that permission
// A route that forgets to declare access is refused with 403 for everyone.
//
// It also blocks cross-site form posts (CSRF): every request that changes something
// must carry the header  x-aibos-csrf: 1  , which a foreign web page cannot add.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthService, SessionUser } from '@aibos/auth';
import type { Pool } from '@aibos/database';
import { writeAudit, writeSecurityEvent } from '@aibos/audit';
import { checkPermission, loadUserPermissions, type Subject } from '@aibos/permissions';

export type RouteAccess = 'public' | 'session' | { permission: string };

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyRequest {
    sessionUser: SessionUser | null;
    subject: Subject;
  }
}

export const CSRF_HEADER = 'x-aibos-csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerGuard(
  app: FastifyInstance,
  deps: { pool: Pool; auth: AuthService; cookieName: string },
): void {
  app.decorateRequest('sessionUser', null);
  app.decorateRequest('subject', null as never); // set in onRequest below

  app.addHook('onRoute', (route) => {
    if (!route.config?.access) {
      app.log.warn(`Route ${route.method} ${route.url} has no access rule: it will always be denied (403).`);
    }
  });

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    request.subject = { kind: 'anonymous' };
    if (request.is404) return; // unknown URL: the normal 404 answer

    if (!SAFE_METHODS.has(request.method) && request.headers[CSRF_HEADER] !== '1') {
      return reply.code(403).send({ error: 'csrf_header_missing' });
    }

    const access = request.routeOptions.config?.access;
    if (!access) {
      await deny(deps.pool, request, null, 'route_has_no_access_rule');
      return reply.code(403).send({ error: 'forbidden' });
    }
    if (access === 'public') return;

    const token = request.cookies?.[deps.cookieName];
    const user = await deps.auth.authenticate(token);
    if (!user) return reply.code(401).send({ error: 'not_authenticated' });

    request.sessionUser = user;
    request.subject = {
      kind: 'user',
      userId: user.userId,
      isFounder: user.isFounder,
      permissions: await loadUserPermissions(deps.pool, user.userId),
    };
    if (access === 'session') return;

    const decision = checkPermission(request.subject, access.permission);
    if (!decision.allowed) {
      await deny(deps.pool, request, user.userId, decision.reason, access.permission);
      return reply.code(403).send({ error: 'forbidden' });
    }
  });
}

async function deny(
  pool: Pool,
  request: FastifyRequest,
  userId: number | null,
  reason: string,
  permission?: string,
): Promise<void> {
  const route = request.routeOptions.url ?? request.url.split('?')[0];
  await writeSecurityEvent(pool, {
    eventType: 'permission_denied',
    severity: 'low',
    userId,
    ip: request.ip,
    description: `Denied ${request.method} ${route}: ${reason}`,
    details: { reason, permission: permission ?? null, route, method: request.method },
  });
  await writeAudit(pool, {
    actorType: userId ? 'user' : 'system',
    actorUserId: userId,
    action: 'authz.denied',
    entityType: 'route',
    after: { reason, permission: permission ?? null, route, method: request.method },
    requestId: request.id,
    ip: request.ip,
  });
}
