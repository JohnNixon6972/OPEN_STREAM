import 'server-only';
import { createHash } from 'node:crypto';
import { getEnv } from './env';

/**
 * Client identity for abuse protection.
 *
 * X-Forwarded-For is trivially spoofable by any client talking directly to the app, so
 * honouring it unconditionally would let an attacker bypass every IP-keyed rate limit by
 * sending a random header. It is therefore read ONLY when TRUST_PROXY is explicitly set,
 * which is correct exactly when a reverse proxy you control rewrites the header.
 */
export function getClientIp(request: Request): string {
  const env = getEnv();

  if (env.TRUST_PROXY) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      // Left-most entry is the original client; the rest are proxies.
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    }
    const realIp = request.headers.get('x-real-ip');
    if (realIp) return realIp.trim();
  }

  // Next.js does not expose the socket address to route handlers. Without a trusted proxy
  // we deliberately collapse everyone into one bucket rather than trusting a spoofable
  // header: a shared, conservative limit is safer than a bypassable per-IP one.
  return env.TRUST_PROXY ? 'unknown' : 'direct';
}

/**
 * One-way hash of an IP for storage. We keep enough to correlate abuse from one source
 * without retaining a plain personal identifier in the database.
 */
export function hashIp(ip: string): string {
  return createHash('sha256').update(`${getEnv().AUTH_SECRET}:${ip}`).digest('hex').slice(0, 32);
}

export function getUserAgent(request: Request): string | null {
  const value = request.headers.get('user-agent');
  if (!value) return null;
  return value.slice(0, 256);
}
