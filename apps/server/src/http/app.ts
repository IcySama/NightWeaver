import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { accountRoutes, backupRoutes } from '../routes/account.ts';
import { adminRoutes, announcementRoutes } from '../routes/admin.ts';
import { assetRoutes } from '../routes/assets.ts';
import { authRoutes } from '../routes/auth.ts';
import { characterRoutes } from '../routes/characters.ts';
import { discoverRoutes } from '../routes/discover.ts';
import { chatRoutes } from '../routes/chats.ts';
import { llmRoutes } from '../routes/llm.ts';
import { inviteRoutes } from '../routes/invites.ts';
import type { AppEnv, Deps } from './context.ts';
import { ApiError } from './errors.ts';
import { loadSession } from './session.ts';

export interface AppOptions {
  /** Built web app to serve (apps/web/dist). Omitted in development and tests. */
  webDist?: string;
}

export function createApp(deps: Deps, options: AppOptions = {}) {
  const limit = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'That request is too large.');
      },
    });
  const smallBody = limit(1024 * 1024);
  const uploadBody = limit(21 * 1024 * 1024);

  const api = new Hono<AppEnv>()
    .use((c, next) => (c.req.path.endsWith('/characters/import') ? uploadBody(c, next) : smallBody(c, next)))
    .use(loadSession)
    .get('/health', (c) => c.json({ ok: true }))
    .route('/', authRoutes)
    .route('/invites', inviteRoutes)
    .route('/characters', characterRoutes)
    .route('/discover', discoverRoutes)
    .route('/chats', chatRoutes)
    .route('/llm', llmRoutes)
    .route('/assets', assetRoutes)
    .route('/me', accountRoutes)
    .route('/admin/backups', backupRoutes)
    .route('/admin', adminRoutes)
    .route('/announcements', announcementRoutes);

  const app = new Hono<AppEnv>();

  app.use(async (c, next) => {
    c.set('deps', deps);
    await next();
  });

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        // RisuRealm cards are downloaded by the browser through its documented API.
        connectSrc: ["'self'", 'https://realm.risuai.net'],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
      // HSTS is left to the HTTPS proxy, so plain-HTTP LAN access keeps working.
      strictTransportSecurity: false,
      referrerPolicy: 'same-origin',
      permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
    }),
  );

  // Rejects state-changing requests from other origins (Origin + Sec-Fetch-Site checks).
  app.use('/api/*', csrf());
  app.route('/api', api);
  app.all('/api/*', () => {
    throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  });

  if (options.webDist && existsSync(join(options.webDist, 'index.html'))) {
    const root = options.webDist;
    const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
    // Scripts and styles shrink to about a third. Only static files: the chat event stream must not be buffered.
    app.use('/assets/*', compress());
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    // The service worker and manifest must be re-checked on every visit so updates arrive.
    app.use('/*', async (c, next) => {
      await next();
      if (c.res.ok && (c.req.path === '/sw.js' || c.req.path === '/manifest.webmanifest')) c.header('Cache-Control', 'no-cache');
    });
    app.use('/*', serveStatic({ root }));
    // Client-side routes fall back to the SPA shell.
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-cache');
      return c.html(indexHtml);
    });
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      for (const [k, v] of Object.entries(err.headers ?? {})) c.header(k, v);
      return c.json(err.toBody(), err.status);
    }
    if ('getResponse' in err && typeof err.getResponse === 'function') {
      // Hono's own HTTPExceptions, e.g. from the CSRF middleware.
      const res = err.getResponse() as Response;
      return c.json({ error: { code: res.status === 403 ? 'FORBIDDEN' : 'INTERNAL', message: err.message || 'Request rejected.' } }, res.status as 403);
    }
    console.error(err);
    return c.json({ error: { code: 'INTERNAL', message: 'Something went wrong on the server.' } }, 500);
  });

  return app;
}

export type ApiApp = ReturnType<typeof createApp>;
