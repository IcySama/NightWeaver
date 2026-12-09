import { listZip, parseCardFile, readZipEntry } from '@nightweaver/cards';
import { describe, expect, it } from 'vitest';
import { attachment, safeFileName } from '../src/export.ts';
import { importCard, readEvents, startChat } from './chat-helpers.ts';
import { makeHarness, setupAdmin, type Client } from './harness.ts';

type H = ReturnType<typeof makeHarness>;

async function say(h: H, c: Client, chatId: string, content: string, reply: string) {
  h.llm.reply = reply;
  expect((await c.post(`/chats/${chatId}/messages`, { content })).status).toBe(201);
  await readEvents(c, chatId);
}

async function member(h: H, admin: Client) {
  const { code } = (await admin.post('/invites', {})).json;
  const c = h.client();
  expect((await c.post('/auth/register', { inviteCode: code, username: 'sam', displayName: 'Sam', password: 'another long password' })).status).toBe(201);
  return c;
}

const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer());

describe('character card export', () => {
  it('downloads a PNG card that imports back with the same content', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const character = await importCard(c);
    const res = await c.raw(`/characters/${character.id}/card`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toContain('Seraphine.png');
    expect(res.headers.get('cache-control')).toBe('private, no-store');

    const back = parseCardFile(await bytes(res));
    expect(back.spec).toBe('v3');
    expect(back.card.name).toBe('Seraphine');
    expect(back.card.description).toBe('{{char}} is a lighthouse keeper. 🌊');
    expect(back.portrait).not.toBeNull();
  });

  it('only lets the owner export, even for shared characters', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const shared = await importCard(admin, { shareWithEveryone: 'true' });
    const sam = await member(h, admin);
    expect((await sam.get(`/characters/${shared.id}`)).status).toBe(200);
    expect((await sam.raw(`/characters/${shared.id}/card`)).status).toBe(403);
  });
});

describe('chat export', () => {
  it('exports the shown conversation as Markdown and as SillyTavern JSONL with swipes', async () => {
    const h = makeHarness();
    const c = await setupAdmin(h);
    const { chatId } = await startChat(c);
    await say(h, c, chatId, 'Hello there', 'First take.');
    h.llm.reply = 'Second take.';
    await c.post(`/chats/${chatId}/regenerate`);
    await readEvents(c, chatId);

    const md = await c.raw(`/chats/${chatId}/export`);
    expect(md.headers.get('content-type')).toContain('text/markdown');
    const text = await md.text();
    expect(text).toContain('# Seraphine');
    expect(text).toContain('### Icy\n\nHello there');
    expect(text).toContain('Second take.');
    expect(text).not.toContain('First take.');

    const jsonl = await c.raw(`/chats/${chatId}/export?format=jsonl`);
    expect(jsonl.headers.get('content-disposition')).toMatch(/Seraphine - \d{4}-\d{2}-\d{2}\.jsonl/);
    const lines = (await jsonl.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ user_name: 'Icy', character_name: 'Seraphine' });
    expect(lines.at(-2)).toMatchObject({ name: 'Icy', is_user: true, mes: 'Hello there' });
    expect(lines.at(-1)).toMatchObject({ name: 'Seraphine', is_user: false, mes: 'Second take.', swipes: ['First take.', 'Second take.'], swipe_id: 1 });
  });

  it("is private: other people can't export your chat", async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const { chatId } = await startChat(admin);
    const sam = await member(h, admin);
    expect((await sam.raw(`/chats/${chatId}/export`)).status).toBe(404);
  });
});

describe('full data export', () => {
  it('contains your characters, chats with every branch, and nobody else’s data', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const { chatId } = await startChat(admin);
    await say(h, admin, chatId, 'A secret from the admin', 'Noted.');
    await admin.req('PUT', `/chats/${chatId}/memory`, { content: 'They met.' });

    const sam = await member(h, admin);
    const { chatId: samChat } = await startChat(sam);
    await say(h, sam, samChat, 'Sam was here', 'Hi Sam.');

    const res = await sam.raw('/me/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    const zip = await bytes(res);
    const entries = listZip(zip);
    const names = entries.map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['README.txt', 'nightweaver-data.json', 'characters/Seraphine.png']));
    expect(names.some((n) => /^chats\/Seraphine - .*\.md$/.test(n))).toBe(true);
    expect(names.some((n) => /^chats\/sillytavern\/.*\.jsonl$/.test(n))).toBe(true);

    const read = (name: string) => readZipEntry(zip, entries.find((e) => e.name === name)!, 50 << 20).toString('utf8');
    const data = JSON.parse(read('nightweaver-data.json'));
    expect(data.account).toEqual({ username: 'sam', displayName: 'Sam', role: 'member', createdAt: expect.any(String) });
    expect(data.chats).toHaveLength(1);
    expect(data.chats[0].messages.map((m: { content: string }) => m.content)).toContain('Sam was here');

    const everything = entries.map((e) => readZipEntry(zip, e, 50 << 20).toString('latin1')).join('\n');
    expect(everything).not.toContain('A secret from the admin');
    expect(everything).not.toContain('passwordHash');
    expect(everything).not.toContain('$argon2');
  });

  it('needs a signed-in user', async () => {
    const h = makeHarness();
    expect((await h.client().raw('/me/export')).status).toBe(401);
  });
});

describe('backups', () => {
  it('lets the admin run and list backups, keeping only the newest few', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const first = await admin.get('/admin/backups');
    expect(first.json).toMatchObject({ enabled: true, keep: 3, backups: [] });

    for (let i = 0; i < 4; i++) {
      expect((await admin.post('/admin/backups')).status).toBe(200);
      await new Promise((r) => setTimeout(r, 1100)); // names have one-second resolution
    }
    const after = (await admin.get('/admin/backups')).json;
    expect(after.backups).toHaveLength(3);
    expect(after.backups[0].name).toMatch(/^nightweaver-.*\.db$/);
    expect(after.backups[0].bytes).toBeGreaterThan(0);
  }, 15_000);

  it('is admin-only and offers no download', async () => {
    const h = makeHarness();
    const admin = await setupAdmin(h);
    const sam = await member(h, admin);
    expect((await sam.get('/admin/backups')).status).toBe(403);
    expect((await sam.post('/admin/backups')).status).toBe(403);
    await admin.post('/admin/backups');
    const [backup] = (await admin.get('/admin/backups')).json.backups;
    expect((await admin.get(`/admin/backups/${backup.name}`)).status).toBe(404);
  });
});

describe('file names', () => {
  it('strips characters that are not allowed in file names', () => {
    expect(safeFileName('Mizuki: "the/brat" <3')).toBe('Mizuki thebrat 3');
    expect(safeFileName('...')).toBe('untitled');
    expect(safeFileName('水樹 アヤナミ')).toBe('水樹 アヤナミ');
  });

  it('gives an ASCII fallback and a UTF-8 name', () => {
    expect(attachment('水樹.png')).toBe(`attachment; filename="__.png"; filename*=UTF-8''${encodeURIComponent('水樹.png')}`);
  });
});
