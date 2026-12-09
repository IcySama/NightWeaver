import { randomBytes } from 'node:crypto';

/** Crockford base32: no I, L, O or U, so codes are easy to read aloud and type on a phone. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 20 characters × 5 bits = 100 bits of entropy, shown as XXXX-XXXX-XXXX-XXXX-XXXX. */
export function generateInviteCode(): string {
  const bytes = randomBytes(20);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

/** Accepts codes typed with spaces, dashes, lowercase or look-alike letters. */
export function normalizeInviteCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}
