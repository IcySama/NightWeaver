// Renders the PNG app icons from the SVG sources in apps/web/public.
// Run after changing an icon: node scripts/icons.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// sharp is a dependency of the server workspace.
const sharp = createRequire(join(import.meta.dirname, '../apps/server/package.json'))('sharp');
const pub = join(import.meta.dirname, '../apps/web/public');

const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
  // iOS ignores transparency and rounds corners itself, so it gets the full-bleed version.
  ['icon-maskable.svg', 'apple-touch-icon.png', 180],
];

for (const [src, out, size] of jobs) {
  const svg = readFileSync(join(pub, src));
  await sharp(svg, { density: Math.ceil((72 * size) / 64) }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(pub, out));
  console.log(`${out} (${size}px)`);
}
