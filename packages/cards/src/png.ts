import { crc32, inflateSync } from 'node:zlib';
import { CardImportError } from './errors.ts';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Upper bound for any single decoded text chunk. Real cards are well under 1 MB. */
const MAX_TEXT_BYTES = 8 * 1024 * 1024;

export interface PngTextChunk {
  keyword: string;
  text: string;
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && Buffer.from(bytes.buffer, bytes.byteOffset, 8).equals(PNG_SIGNATURE);
}

/**
 * Reads tEXt / zTXt / iTXt chunks from a PNG. Image data is not decoded.
 * Input is untrusted: chunk lengths are bounds-checked and decompression is capped.
 */
export function readPngTextChunks(bytes: Uint8Array): PngTextChunk[] {
  if (!isPng(bytes)) throw new CardImportError('NOT_A_CARD', 'File is not a PNG image.');
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: PngTextChunk[] = [];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) throw new CardImportError('CORRUPT_FILE', 'PNG file is truncated or corrupt.');
    const data = buf.subarray(dataStart, dataEnd);

    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const chunk = decodeTextChunk(type, data);
      if (chunk) out.push(chunk);
    }
    if (type === 'IEND') return out;
    off = dataEnd + 4;
  }
  throw new CardImportError('CORRUPT_FILE', 'PNG file is truncated or corrupt.');
}

function decodeTextChunk(type: string, data: Buffer): PngTextChunk | null {
  const nul = data.indexOf(0);
  if (nul <= 0 || nul > 79) return null;
  const keyword = data.toString('latin1', 0, nul);

  if (type === 'tEXt') return { keyword, text: data.toString('latin1', nul + 1) };

  if (type === 'zTXt') {
    // keyword \0 compressionMethod compressedText
    return { keyword, text: inflateCapped(data.subarray(nul + 2)).toString('latin1') };
  }

  // iTXt: keyword \0 compressionFlag compressionMethod languageTag \0 translatedKeyword \0 text (UTF-8)
  const compressed = data[nul + 1] === 1;
  const langEnd = data.indexOf(0, nul + 3);
  if (langEnd < 0) return null;
  const transEnd = data.indexOf(0, langEnd + 1);
  if (transEnd < 0) return null;
  const raw = data.subarray(transEnd + 1);
  return { keyword, text: (compressed ? inflateCapped(raw) : raw).toString('utf8') };
}

function inflateCapped(data: Buffer): Buffer {
  try {
    return inflateSync(data, { maxOutputLength: MAX_TEXT_BYTES });
  } catch {
    throw new CardImportError('CORRUPT_FILE', 'A compressed text chunk in the PNG could not be read.');
  }
}

/**
 * Returns a copy of the PNG with all character-card text chunks removed and the given
 * tEXt chunks inserted right before IEND. Used for exporting cards.
 */
export function writePngTextChunks(bytes: Uint8Array, chunks: PngTextChunk[]): Buffer {
  if (!isPng(bytes)) throw new CardImportError('NOT_A_CARD', 'File is not a PNG image.');
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Buffer[] = [PNG_SIGNATURE];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const end = off + 12 + len;
    if (end > buf.length) throw new CardImportError('CORRUPT_FILE', 'PNG file is truncated or corrupt.');
    if (type === 'IEND') {
      for (const c of chunks) parts.push(encodeChunk('tEXt', Buffer.concat([Buffer.from(c.keyword, 'latin1'), Buffer.from([0]), Buffer.from(c.text, 'latin1')])));
      parts.push(buf.subarray(off, end));
      return Buffer.concat(parts);
    }
    const isCardChunk = (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') && isCardKeyword(buf.subarray(off + 8, off + 8 + len));
    if (!isCardChunk) parts.push(buf.subarray(off, end));
    off = end;
  }
  throw new CardImportError('CORRUPT_FILE', 'PNG file has no end marker.');
}

function isCardKeyword(data: Buffer): boolean {
  const nul = data.indexOf(0);
  const kw = data.toString('latin1', 0, nul < 0 ? 0 : nul).toLowerCase();
  return kw === 'chara' || kw === 'ccv3';
}

export function encodeChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
