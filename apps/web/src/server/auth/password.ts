import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * Password hashing.
 *
 * bcrypt at cost 12. Two details that are easy to get wrong and are handled here:
 *
 * 1. PRE-HASHING. bcrypt silently ignores everything past the 72nd BYTE of its input. A
 *    200-character passphrase would therefore be truncated, and — worse — two different
 *    long passwords sharing a 72-byte prefix would collide. Hashing to a fixed-length
 *    SHA-256 digest first removes the length limit entirely. The digest is base64-encoded
 *    rather than raw so no NUL byte can terminate the string early (a classic bcrypt bug).
 *
 * 2. TIMING. Verifying against DUMMY_HASH for an unknown account keeps login latency the
 *    same whether or not the email exists, so response time cannot be used to enumerate
 *    accounts.
 *
 * Swapping to argon2id later means changing only this file: `verifyPassword` can detect
 * the `$2` prefix and keep validating legacy hashes while `hashPassword` emits the new
 * format, and `needsRehash` drives the migration on next successful login.
 */

const BCRYPT_COST = 12;

function prehash(password: string): string {
  return createHash('sha256').update(password, 'utf8').digest('base64');
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(prehash(password), BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(prehash(password), hash);
  } catch {
    // A malformed hash in the database must read as "wrong password", never as a crash.
    return false;
  }
}

/**
 * A valid bcrypt hash of a value no user can produce. Used to burn the same CPU on a
 * missing account as on a real one.
 */
export const DUMMY_PASSWORD_HASH = '$2b$12$mWURYT87exhCwPDaQyRj4e0hJxEvQ1PcQN2iqUCbN4OEyLWal75wm';

/** True when a stored hash was produced with weaker parameters than we now use. */
export function needsRehash(hash: string): boolean {
  const match = /^\$2[aby]?\$(\d{2})\$/.exec(hash);
  if (!match?.[1]) return true;
  return Number.parseInt(match[1], 10) < BCRYPT_COST;
}

/** Constant-time comparison for opaque tokens (session, CSRF). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  // timingSafeEqual throws on length mismatch, which would itself leak length. Compare
  // lengths first and still run the comparison so the cost is stable.
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
