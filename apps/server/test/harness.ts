import { RateLimiter } from '../src/auth/rate-limit.ts';
import type { Config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { createApp } from '../src/http/app.ts';
import type { Deps } from '../src/http/context.ts';

export const SETUP_TOKEN = 'test-setup-token';
export const ORIGIN = 'http://nightweaver.test';

const config: Config = { host: '127.0.0.1', port: 0, dataDir: ':memory:', lmStudioUrl: 'http://127.0.0.1:1', trustProxy: false };

export function makeHarness() {
  const deps: Deps = {
    db: openDb(':memory:'),
    config,
    setup: { token: SETUP_TOKEN },
    limits: { ip: new RateLimiter(30, 60_000), username: new RateLimiter(5, 60_000) },
    clientIp: (c) => c.req.header('x-test-ip') ?? '10.0.0.1',
  };
  const app = createApp(deps);
  return { deps, app, client: () => new Client(app) };
}

/** Minimal cookie-keeping client, like one browser. */
export class Client {
  cookie = '';
  private app: ReturnType<typeof createApp>;
  constructor(app: ReturnType<typeof createApp>) {
    this.app = app;
  }

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.request(`${ORIGIN}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        origin: ORIGIN,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) {
      const [pair] = set.split(';');
      this.cookie = pair!.endsWith('=') ? '' : pair!;
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null, setCookie: set };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown, h?: Record<string, string>) => this.req('POST', p, b ?? {}, h);
  del = (p: string) => this.req('DELETE', p);
}

export const admin = { setupToken: SETUP_TOKEN, username: 'Icy', displayName: 'Icy', password: 'correct horse battery' };

export async function setupAdmin(h: ReturnType<typeof makeHarness>) {
  const c = h.client();
  const r = await c.post('/setup', admin);
  if (r.status !== 201) throw new Error(`setup failed: ${JSON.stringify(r.json)}`);
  return c;
}
