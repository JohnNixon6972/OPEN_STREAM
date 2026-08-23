/**
 * Isomorphic random tokens.
 *
 * Uses the Web Crypto API rather than `node:crypto` so the same function works in Edge
 * middleware, in Node route handlers and in the browser. Middleware is the reason this
 * exists: it seeds the CSRF cookie, and the Edge runtime has no `node:crypto`.
 *
 * Server-side identifiers (room ids, invite codes) deliberately still use
 * `@gameroom/database`'s node:crypto implementation — they are never generated at the
 * edge, and keeping id generation in one place next to the schema is worth more than
 * sharing an implementation.
 */

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function randomTokenWeb(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  let output = '';
  for (const byte of bytes) {
    // Modulo bias across a 256-value byte into a 32-symbol alphabet is exactly zero,
    // because 256 is a multiple of 32.
    output += CROCKFORD[byte % 32];
  }
  return output;
}
