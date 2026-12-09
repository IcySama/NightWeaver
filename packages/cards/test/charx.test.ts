import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCardFile } from '../src/index.ts';
import { makePng } from './helpers.ts';

/** Builds a minimal ZIP (deflated entries) the way CHARX exporters do. */
function makeZip(files: Record<string, Buffer | string>, { store = false } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const data = store ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, eocd]);
}

const v3 = (assets: unknown[] = []) =>
  JSON.stringify({
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: { name: 'Hana', description: '{{char}} runs a flower shop.', first_mes: 'Welcome!', creator: 'someone', tags: ['Slice of life'], assets },
  });

describe('CHARX cards', () => {
  it('reads card.json and uses the main icon as the portrait', () => {
    const portrait = Buffer.from(makePng([]));
    const zip = makeZip({
      'card.json': v3([
        { type: 'icon', uri: 'embeded://assets/icon/image/main.png', name: 'main', ext: 'png' },
        { type: 'emotion', uri: 'embeded://assets/emotion/happy.png', name: 'happy', ext: 'png' },
      ]),
      'assets/icon/image/main.png': portrait,
      'module.risum': 'ignored',
    });
    const r = parseCardFile(zip);
    expect(r.spec).toBe('v3');
    expect(r.card.name).toBe('Hana');
    expect(r.card.creator).toBe('someone');
    expect(r.portrait).toEqual({ bytes: portrait, mimeType: 'image/png' });
    // Expressions are not imported yet, and the user is told so; the icon itself is not "extra".
    expect(r.warnings).toEqual(['This card references extra assets (e.g. expressions or backgrounds) that are not imported yet.']);
  });

  it('works with stored (uncompressed) entries and without any portrait', () => {
    const r = parseCardFile(makeZip({ 'card.json': v3() }, { store: true }));
    expect(r.card.name).toBe('Hana');
    expect(r.portrait).toBeNull();
    expect(r.warnings).toEqual([]);
  });

  it('explains what is wrong with bad archives', () => {
    expect(() => parseCardFile(makeZip({ 'readme.txt': 'hi' }))).toThrow(/no card\.json/);
    const zip = makeZip({ 'card.json': v3() });
    expect(() => parseCardFile(zip.subarray(0, zip.length - 30))).toThrow(/damaged/);
  });

  it('refuses entries that would inflate beyond the limit', () => {
    const bomb = makeZip({ 'card.json': v3(), 'assets/icon/image/main.png': Buffer.alloc(25 * 1024 * 1024) });
    const json = JSON.parse(v3([{ type: 'icon', uri: 'embeded://assets/icon/image/main.png', name: 'main' }]));
    const withIcon = makeZip({ 'card.json': JSON.stringify(json), 'assets/icon/image/main.png': Buffer.alloc(25 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => parseCardFile(withIcon)).toThrow(/too large/);
  });
});
