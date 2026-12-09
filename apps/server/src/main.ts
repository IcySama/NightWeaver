import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { count } from 'drizzle-orm';
import type { Context } from 'hono';
import { randomToken } from './auth/crypto.ts';
import { RateLimiter } from './auth/rate-limit.ts';
import { deleteExpiredSessions } from './auth/sessions.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { users } from './db/schema.ts';
import { createApp } from './http/app.ts';
import type { Deps } from './http/context.ts';
import { lanAddresses } from './net.ts';

const config = loadConfig();
const db = openDb(config.dataDir);
deleteExpiredSessions(db);
setInterval(() => deleteExpiredSessions(db), 6 * 60 * 60 * 1000).unref();

const hasUsers = (db.select({ n: count() }).from(users).get()?.n ?? 0) > 0;
const setup = { token: hasUsers ? null : randomToken(9) };

const FIFTEEN_MIN = 15 * 60 * 1000;

function clientIp(c: Context): string {
  if (config.trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  return getConnInfo(c).remote.address ?? 'unknown';
}

const deps: Deps = {
  db,
  config,
  setup,
  limits: { ip: new RateLimiter(30, FIFTEEN_MIN), username: new RateLimiter(5, FIFTEEN_MIN) },
  clientIp,
};

const app = createApp(deps, { webDist: resolve(import.meta.dirname, '../../web/dist') });

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  const urls = [`http://localhost:${info.port}`, ...lanAddresses().map((a) => `http://${a}:${info.port}`)];
  console.log(`\n  NightWeaver is running`);
  for (const u of urls) console.log(`  → ${u}`);
  console.log(`  Data: ${config.dataDir}`);
  if (setup.token) {
    console.log(`\n  First-run setup: open the app and enter this setup code to create your admin account:`);
    console.log(`\n      ${setup.token}\n`);
  }
});
