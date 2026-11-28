// Builds the API application. server.ts starts it; tests call buildApp() directly.

import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { ZodError } from 'zod';
import type { AppConfig } from '@aibos/config';
import type { Pool } from '@aibos/database';
import { AuthService, DEFAULT_LIMITS, type AuthLimits } from '@aibos/auth';
import { registerGuard } from './guard.js';
import { authRoutes } from './routes/auth.js';
import { businessRoutes } from './routes/businesses.js';
import { taskRoutes } from './routes/tasks.js';
import { approvalRoutes } from './routes/approvals.js';
import { dashboardRoutes } from './routes/dashboard.js';

export { decideApproval } from './routes/approvals.js';
export { newUlid } from './lib/common.js';

export interface BuildAppOptions {
  config: AppConfig;
  pool: Pool;
  authLimits?: Partial<AuthLimits>;
  logger?: boolean;
  /** Tests use this to add extra routes before the app is sealed. */
  beforeReady?: (app: FastifyInstance) => void | Promise<void>;
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { config, pool } = opts;
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 64 * 1024,
    // The API listens on 127.0.0.1 behind the Next.js server; trust only that local hop.
    trustProxy: '127.0.0.1',
  });
  const auth = new AuthService(pool, config, opts.authLimits);

  await app.register(cookie);
  registerGuard(app, { pool, auth, cookieName: config.SESSION_COOKIE_NAME });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: 'invalid_input',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'bad_request' });
    }
    request.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  app.get('/health', { config: { access: 'public' } }, async () => ({ ok: true, service: 'ai-bos-api' }));

  await app.register(authRoutes, {
    auth,
    cookieName: config.SESSION_COOKIE_NAME,
    cookieSecure: config.COOKIE_SECURE,
    sessionHours: config.SESSION_ABSOLUTE_HOURS,
    pendingMinutes: opts.authLimits?.pendingSessionMinutes ?? DEFAULT_LIMITS.pendingSessionMinutes,
  });
  await app.register(businessRoutes, { pool });
  await app.register(taskRoutes, { pool });
  await app.register(approvalRoutes, { pool });
  await app.register(dashboardRoutes, { pool });

  if (opts.beforeReady) await opts.beforeReady(app);
  return app;
}
