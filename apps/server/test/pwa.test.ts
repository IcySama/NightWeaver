import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { admin, makeHarness, SETUP_TOKEN } from './harness.ts';

/** Node's server bindings, as @hono/node-server passes them: just the socket's peer address. */
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

async function setupCookie(h: ReturnType<typeof makeHarness>, headers: Record<string, string>, peer: string) {
  const res = await h.app.request(
    'http://pc.tailnet.ts.net/api/setup',
    { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://pc.tailnet.ts.net', ...headers }, body: JSON.stringify({ ...admin, setupToken: SETUP_TOKEN }) },
    from(peer),
  );
  expect(res.status).toBe(201);
  return res.headers.get('set-cookie') ?? '';
}

describe('HTTPS behind a proxy', () => {
  it('marks the session cookie Secure when a local proxy says the visit is HTTPS', async () => {
    const h = makeHarness({ config: { trustProxy: true } });
    expect(await setupCookie(h, { 'x-forwarded-proto': 'https' }, '127.0.0.1')).toMatch(/; Secure/);
  });

  it('uses NW_PUBLIC_URL when the proxy sends no X-Forwarded-Proto', async () => {
    const h = makeHarness({ config: { trustProxy: true, publicUrl: new URL('https://pc.tailnet.ts.net') } });
    expect(await setupCookie(h, { host: 'pc.tailnet.ts.net' }, '::1')).toMatch(/; Secure/);
  });

  it('ignores forwarded headers from other machines on the LAN', async () => {
    const h = makeHarness({ config: { trustProxy: true } });
    expect(await setupCookie(h, { 'x-forwarded-proto': 'https' }, '192.168.1.50')).not.toMatch(/Secure/);
  });

  it('ignores forwarded headers when NW_TRUST_PROXY is off', async () => {
    const h = makeHarness();
    expect(await setupCookie(h, { 'x-forwarded-proto': 'https' }, '127.0.0.1')).not.toMatch(/Secure/);
  });
});

describe('installable app files', () => {
  const dist = mkdtempSync(join(tmpdir(), 'nw-dist-'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>NightWeaver</title>');
  writeFileSync(join(dist, 'sw.js'), 'self.addEventListener("fetch", () => {});');
  writeFileSync(join(dist, 'manifest.webmanifest'), '{"name":"NightWeaver"}');
  const h = makeHarness({ webDist: dist });

  it('serves the service worker and manifest so updates are always picked up', async () => {
    const sw = await h.app.request('http://x/sw.js');
    expect(sw.status).toBe(200);
    expect(sw.headers.get('content-type')).toMatch(/javascript/);
    expect(sw.headers.get('cache-control')).toBe('no-cache');

    const manifest = await h.app.request('http://x/manifest.webmanifest');
    expect(manifest.headers.get('content-type')).toMatch(/manifest\+json/);
    expect(manifest.headers.get('cache-control')).toBe('no-cache');
  });

  it('falls back to the app shell for client-side routes', async () => {
    const res = await h.app.request('http://x/chats/123');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('NightWeaver');
  });
});

describe('static file compression', () => {
  const dist = mkdtempSync(join(tmpdir(), 'nw-dist-'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>NightWeaver</title>');
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'app-abc123.js'), 'console.log("night weaver");\n'.repeat(500));
  const h = makeHarness({ webDist: dist });

  it('compresses scripts and caches them for a year', async () => {
    const res = await h.app.request('http://x/assets/app-abc123.js', { headers: { 'accept-encoding': 'gzip, br' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toMatch(/gzip|br|deflate/);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('leaves the API alone so chat streams are not buffered', async () => {
    const res = await h.app.request('http://x/api/health', { headers: { 'accept-encoding': 'gzip' } });
    expect(res.headers.get('content-encoding')).toBeNull();
  });
});
