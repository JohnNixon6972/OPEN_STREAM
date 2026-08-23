import { randomBytes } from 'node:crypto';

/**
 * Identifier generation.
 *
 * Room ids and invite codes appear in URLs and are the only thing standing between a
 * stranger and a private room's existence, so they are generated from the CSPRNG and
 * encoded in Crockford base32 — case-insensitive, no I/L/O/U, so they survive being read
 * aloud over voice chat without becoming ambiguous.
 *
 * `crypto.randomUUID()` would also be fine entropy-wise but produces long, hyphenated,
 * obviously-machine ids; and cuid/nanoid would add a dependency for something this small.
 */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Encode raw bytes as Crockford base32, without padding. */
function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += CROCKFORD[(value << (5 - bits)) & 31];
  }
  return output;
}

/** Cryptographically random Crockford-base32 string of the requested length. */
export function randomToken(length: number): string {
  const bytes = randomBytes(Math.ceil((length * 5) / 8) + 1);
  return encodeBase32(bytes).slice(0, length);
}

/** Prefixed, sortable-free opaque id. 20 chars of base32 ≈ 100 bits of entropy. */
export function newId(prefix: string): string {
  return `${prefix}_${randomToken(20)}`;
}

export const newUserId = (): string => newId('usr');
export const newSessionId = (): string => newId('ses');
export const newRoomId = (): string => newId('rm');
export const newMemberId = (): string => newId('mem');
export const newInviteId = (): string => newId('inv');
export const newBanId = (): string => newId('ban');
export const newAuditId = (): string => newId('aud');

/**
 * Normalise a user-supplied invite code. Crockford base32 treats I/L as 1 and O as 0, so
 * a code read aloud and mistyped still resolves. Applied before every lookup.
 */
export function normalizeInviteCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0')
    .replace(/[^0-9A-Z]/g, '');
}
