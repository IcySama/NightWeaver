import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { count } from 'drizzle-orm';
import type { Context } from 'hono';
import { AssetStore } from './assets.ts';
import { Backups } from './backup.ts';
import { randomToken } from './auth/crypto.ts';
import { ChatMemory } from './llm/memory.ts';
import { GenerationManager } from './llm/generation.ts';
import { LmStudioClient } from './llm/lmstudio.ts';
import { RateLimiter } from './auth/rate-limit.ts';
import { deleteExpiredSessions } from './auth/sessions.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { users } from './db/schema.ts';
import { createApp } from './http/app.ts';
import type { Deps } from './http/context.ts';
import { viaTrustedProxy } from './http/proxy.ts';
import { lanAddresses } from './net.ts';

const config = loadConfig();
const db = openDb(config.dataDir);
deleteExpiredSessions(db);
GenerationManager.recoverInterrupted(db);
setInterval(() => deleteExpiredSessions(db), 6 * 60 * 60 * 1000).unref();

const hasUsers = (db.select({ n: count() }).from(users).get()?.n ?? 0) > 0;
const setup = { token: hasUsers ? null : randomToken(9) };

const FIFTEEN_MIN = 15 * 60 * 1000;

function clientIp(c: Context): string {
  if (viaTrustedProxy(c, config.trustProxy)) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  return getConnInfo(c).remote.address ?? 'unknown';
}

const backups = new Backups(db.$client, config.dataDir, config.backupKeep);
backups.start();

const llm = new LmStudioClient(config.lmStudioUrl);
const memory = new ChatMemory({ db, llm });
const generations = new GenerationManager({ db, llm, concurrency: config.llmConcurrency, onComplete: (chatId) => void memory.maybeSummarize(chatId) });

const deps: Deps = {
  db,
  config,
  setup,
  assets: new AssetStore(config.dataDir),
  llm,
  generations,
  memory,
  backups,
  limits: { ip: new RateLimiter(30, FIFTEEN_MIN), username: new RateLimiter(5, FIFTEEN_MIN) },
  clientIp,
};

const app = createApp(deps, { webDist: resolve(import.meta.dirname, '../../web/dist') });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    generations.stopAll();
    process.exit(0);
  });
}

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  const urls = [`http://localhost:${info.port}`, ...lanAddresses().map((a) => `http://${a}:${info.port}`)];
  console.log(`\n  NightWeaver is running`);
  for (const u of urls) console.log(`  → ${u}`);
  if (config.publicUrl) console.log(`  → ${config.publicUrl.origin} (through your proxy)`);
  console.log(`  Data: ${config.dataDir}`);
  console.log(backups.enabled ? `  Backups: ${backups.dir} (daily, keeping ${backups.keep})` : '  Backups: off (NW_BACKUP_KEEP=0)');
  console.log(`  LM Studio: ${config.lmStudioUrl}`);
  if (setup.token) {
    console.log(`\n  First-run setup: open the app and enter this setup code to create your admin account:`);
    console.log(`\n      ${setup.token}\n`);
  }
});
