import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listZip, readZipEntry, writeZip } from '../src/index.ts';

describe('writeZip', () => {
  const files = [
    { name: 'data.json', data: Buffer.from(JSON.stringify({ hello: 'wörld', n: [1, 2, 3] }).repeat(50)) },
    { name: 'cards/Mizuki Ayanami.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), store: true },
    { name: 'empty.txt', data: Buffer.alloc(0) },
  ];
  const zip = writeZip(files, new Date(2026, 11, 9, 18, 30, 0));

  it('round-trips through our own reader', () => {
    const entries = listZip(zip);
    expect(entries.map((e) => e.name)).toEqual(files.map((f) => f.name));
    for (const [i, e] of entries.entries()) expect(readZipEntry(zip, e, 1 << 20)).toEqual(files[i]!.data);
    expect(entries[0]!.method).toBe(8);
    expect(entries[1]!.method).toBe(0);
  });

  it('is a valid archive for standard tools', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-zip-'));
    writeFileSync(join(dir, 'a.zip'), zip);
    const out = execFileSync('unzip', ['-t', join(dir, 'a.zip')], { encoding: 'utf8' });
    expect(out).toContain('No errors detected');
  });
});
