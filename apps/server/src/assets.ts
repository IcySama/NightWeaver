import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { AssetVariant } from '@nightweaver/shared';

/** Reject absurd images before decoding them (decompression bombs). */
const MAX_PIXELS = 40_000_000;

const VARIANTS: Record<Exclude<AssetVariant, 'original'>, number> = { thumb: 256, card: 900 };

export const isAssetHash = (s: string) => /^[a-f0-9]{64}$/.test(s);

/**
 * Content-addressed image store: <dataDir>/assets/ab/<sha256>/{original,card.webp,thumb.webp}.
 * Re-importing the same portrait reuses the files.
 */
export class AssetStore {
  private readonly root: string;
  constructor(dataDir: string) {
    this.root = join(dataDir, 'assets');
  }

  private dir(hash: string) {
    return join(this.root, hash.slice(0, 2), hash);
  }

  /** Validates and stores an image. Returns its hash, or throws if it is not a usable image. */
  async putImage(bytes: Buffer): Promise<string> {
    const hash = createHash('sha256').update(bytes).digest('hex');
    const dir = this.dir(hash);
    if (await exists(join(dir, 'thumb.webp'))) return hash;

    const meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
    if (!meta.width || !meta.height) throw new Error('not an image');
    await mkdir(dir, { recursive: true });
    await atomicWrite(join(dir, 'original'), bytes);
    for (const [name, width] of Object.entries(VARIANTS)) {
      const out = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      await atomicWrite(join(dir, `${name}.webp`), out);
    }
    return hash;
  }

  async read(hash: string, variant: AssetVariant): Promise<{ bytes: Buffer; type: string } | null> {
    if (!isAssetHash(hash)) return null;
    const file = join(this.dir(hash), variant === 'original' ? 'original' : `${variant}.webp`);
    try {
      const bytes = await readFile(file);
      return { bytes, type: variant === 'original' ? sniffType(bytes) : 'image/webp' };
    } catch {
      return null;
    }
  }
}

async function exists(p: string) {
  return stat(p).then(
    () => true,
    () => false,
  );
}

async function atomicWrite(path: string, data: Buffer) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
}

function sniffType(b: Buffer) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'image/gif';
  return 'application/octet-stream';
}
