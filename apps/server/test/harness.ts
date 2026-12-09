import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LlmModel } from '@nightweaver/shared';
import { AssetStore } from '../src/assets.ts';
import { Backups } from '../src/backup.ts';
import { RateLimiter } from '../src/auth/rate-limit.ts';
import { GenerationManager } from '../src/llm/generation.ts';
import { ChatMemory, SUMMARY_SYSTEM_PROMPT } from '../src/llm/memory.ts';
import { LlmError, type LlmClient, type StreamEvent, type StreamParams } from '../src/llm/lmstudio.ts';
import { MOOD_SYSTEM_PROMPT } from '../src/llm/mood.ts';
import type { Config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { createApp } from '../src/http/app.ts';
import type { Deps } from '../src/http/context.ts';

export const SETUP_TOKEN = 'test-setup-token';
export const ORIGIN = 'http://nightweaver.test';

const config: Config = { host: '127.0.0.1', port: 0, dataDir: ':memory:', lmStudioUrl: 'http://127.0.0.1:1', trustProxy: false, publicUrl: null, llmConcurrency: 1, backupKeep: 3 };

/**
 * Scriptable stand-in for LM Studio. Each reply streams `reply` word by word;
 * set `gate` to hold the stream until `release()` is called.
 */
export class FakeLlm implements LlmClient {
  models: LlmModel[] = [{ key: 'test/model', displayName: 'Test Model', loaded: true, loadedContext: 8192, maxContext: 32768, supportsReasoning: false }];
  reply = 'Hello there, traveller.';
  reasoning = '';
  unreachable = false;
  failWith: LlmError | null = null;
  calls: StreamParams[] = [];
  /** Answer to the small mood request that follows each reply; null makes it fail. */
  mood: string | null = '😳 Flustered.';
  moodCalls: StreamParams[] = [];
  /** Answer to summary requests ("story so far"). */
  summary = 'They met at the lighthouse and became friends.';
  summaryCalls: StreamParams[] = [];
  private gate: Promise<void> | null = null;
  private open: (() => void) | null = null;

  hold() {
    this.gate = new Promise((r) => (this.open = r));
  }
  release() {
    this.open?.();
    this.gate = null;
  }

  async listModels() {
    if (this.unreachable) throw new LlmError('UNREACHABLE', 'Cannot reach LM Studio.');
    return this.models;
  }

  async *streamChat(p: StreamParams): AsyncGenerator<StreamEvent> {
    if (p.messages[0]?.content === SUMMARY_SYSTEM_PROMPT) {
      this.summaryCalls.push(p);
      yield { type: 'delta', content: this.summary, reasoning: '' };
      return;
    }
    if (p.messages[0]?.content === MOOD_SYSTEM_PROMPT) {
      this.moodCalls.push(p);
      if (this.mood === null) throw new LlmError('UPSTREAM', 'mood failed');
      yield { type: 'delta', content: this.mood, reasoning: '' };
      return;
    }
    this.calls.push(p);
    if (this.reasoning) yield { type: 'delta', content: '', reasoning: this.reasoning };
    const words = this.reply.split(/(?<= )/);
    for (const [i, w] of words.entries()) {
      if (i === 1 && this.gate) await Promise.race([this.gate, new Promise((r) => p.signal.addEventListener('abort', r))]);
      if (p.signal.aborted) return;
      if (this.failWith && i === 1) throw this.failWith;
      yield { type: 'delta', content: w, reasoning: '' };
      await new Promise((r) => setTimeout(r, 1));
    }
    yield { type: 'finish', reason: 'stop' };
  }
}

export function makeHarness(opts: { config?: Partial<Config>; webDist?: string } = {}) {
  const db = openDb(':memory:');
  const llm = new FakeLlm();
  const memory = new ChatMemory({ db, llm });
  const deps: Deps = {
    db,
    config: { ...config, ...opts.config },
    setup: { token: SETUP_TOKEN },
    assets: new AssetStore(mkdtempSync(join(tmpdir(), 'nw-test-'))),
    llm,
    memory,
    backups: new Backups(db.$client, mkdtempSync(join(tmpdir(), 'nw-backup-')), 3),
    generations: new GenerationManager({ db, llm, concurrency: 1, flushMs: 5, onComplete: (chatId) => void memory.maybeSummarize(chatId) }),
    limits: { ip: new RateLimiter(30, 60_000), username: new RateLimiter(5, 60_000) },
    clientIp: (c) => c.req.header('x-test-ip') ?? '10.0.0.1',
  };
  const app = createApp(deps, { webDist: opts.webDist });
  return { deps, app, llm, client: () => new Client(app) };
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
  /** Multipart upload, like the browser's FormData. */
  async upload(path: string, fields: Record<string, string | Blob>) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    const res = await this.app.request(`${ORIGIN}/api${path}`, { method: 'POST', headers: { origin: ORIGIN, cookie: this.cookie }, body: form });
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  }

  /** Raw response, e.g. for SSE streams and images. */
  raw(path: string) {
    return this.app.request(`${ORIGIN}/api${path}`, { headers: { cookie: this.cookie } });
  }

  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown, h?: Record<string, string>) => this.req('POST', p, b ?? {}, h);
  patch = (p: string, b?: unknown) => this.req('PATCH', p, b ?? {});
  del = (p: string) => this.req('DELETE', p);
}

export const admin = { setupToken: SETUP_TOKEN, username: 'Icy', displayName: 'Icy', password: 'correct horse battery' };

export async function setupAdmin(h: ReturnType<typeof makeHarness>) {
  const c = h.client();
  const r = await c.post('/setup', admin);
  if (r.status !== 201) throw new Error(`setup failed: ${JSON.stringify(r.json)}`);
  return c;
}
