/**
 * Runs the importer over real third-party cards in fixtures/private/ (gitignored, never committed).
 * Skipped when the folder is empty, e.g. in CI.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CardImportError, parseCardFile } from '../src/index.ts';

const dir = join(import.meta.dirname, '../../../fixtures/private');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(png|json)$/i.test(f)) : [];

describe.skipIf(files.length === 0)('real cards', () => {
  for (const file of files) {
    it(file, () => {
      const bytes = readFileSync(join(dir, file));
      let r;
      try {
        r = parseCardFile(bytes);
      } catch (e) {
        // A plain portrait (no embedded card) is a legitimate input; it must fail with the friendly code.
        expect(e).toBeInstanceOf(CardImportError);
        expect((e as CardImportError).code).toBe('NO_CARD_DATA');
        return;
      }
      expect(r.card.name.length).toBeGreaterThan(0);
      expect(r.card.firstMessage.length).toBeGreaterThan(0);
      expect(r.card.creator.length).toBeGreaterThan(0);
      if (file.endsWith('.png')) expect(r.portrait).not.toBeNull();
    });
  }
});
