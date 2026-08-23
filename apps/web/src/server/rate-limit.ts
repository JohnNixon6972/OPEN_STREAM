import 'server-only';
import type { RateLimitPolicy } from '@gameroom/config';
import { getEnv } from './env';
import { log } from './logger';
import { withRedis } from './redis';
import { ApiError } from './api/errors';

/**
 * Fixed-window rate limiting.
 *
 * A fixed window is chosen over a sliding log or token bucket deliberately: it needs one
 * counter per key instead of a list, survives a Redis restart harmlessly, and its only
 * real weakness — up to 2x the limit across a window boundary — is irrelevant at the
 * scale this protects against (credential stuffing, invite farming, join storms).
 *
 * Atomicity matters. INCR followed by a separate EXPIRE can leave an immortal key if the
 * process dies in between, which would permanently lock a user out. The MULTI below
 * pairs them, and `EXPIRE ... NX` makes the TTL stick to the FIRST increment of a window
 * rather than sliding forward on every request (which would turn the window into a
 * rolling ban).
 */

const logger = log('rate-limit');

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds when the current window ends. */
  resetAt: number;
  retryAfterSeconds: number;
}

/** Per-process fallback used when Redis is unavailable. */
type MemoryEntry = { count: number; resetAt: number };
const globalForLimiter = globalThis as unknown as {
  __gameroomRateLimit?: Map<string, MemoryEntry>;
};

function memoryStore(): Map<string, MemoryEntry> {
  if (!globalForLimiter.__gameroomRateLimit) {
    globalForLimiter.__gameroomRateLimit = new Map();
  }
  return globalForLimiter.__gameroomRateLimit;
}

function memoryIncrement(key: string, windowSeconds: number): { count: number; resetAt: number } {
  const store = memoryStore();
  const now = Date.now();

  // Opportunistic sweep so a long-lived process does not accumulate dead keys.
  if (store.size > 5_000) {
    for (const [k, v] of store) {
      if (v.resetAt <= now) store.delete(k);
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    const entry = { count: 1, resetAt: now + windowSeconds * 1_000 };
    store.set(key, entry);
    return entry;
  }
  existing.count += 1;
  return existing;
}

function buildKey(policy: RateLimitPolicy, subject: string): string {
  return `rl:${policy.id}:${subject}`;
}

/**
 * Consume one unit of the policy's budget for `subject`.
 * Never throws — inspect `allowed` on the result, or use {@link enforceRateLimit}.
 */
export async function checkRateLimit(
  policy: RateLimitPolicy,
  subject: string,
): Promise<RateLimitResult> {
  const env = getEnv();
  if (env.RATE_LIMIT_DISABLED) {
    return {
      allowed: true,
      limit: policy.limit,
      remaining: policy.limit,
      resetAt: Date.now() + policy.windowSeconds * 1_000,
      retryAfterSeconds: 0,
    };
  }

  const key = buildKey(policy, subject);

  const { count, resetAt } = await withRedis(
    async (client) => {
      const results = await client
        .multi()
        .incr(key)
        .expire(key, policy.windowSeconds, 'NX')
        .pttl(key)
        .exec();

      if (!results) throw new Error('redis MULTI returned no result');

      const incr = results[0]?.[1];
      const pttl = results[2]?.[1];
      const nextCount = typeof incr === 'number' ? incr : Number(incr ?? 0);
      // PTTL returns -1 (no expiry) or -2 (no key) in edge cases; fall back to a full
      // window rather than reporting a nonsensical reset time.
      const ttlMs = typeof pttl === 'number' && pttl > 0 ? pttl : policy.windowSeconds * 1_000;

      return { count: nextCount, resetAt: Date.now() + ttlMs };
    },
    () => memoryIncrement(key, policy.windowSeconds),
  );

  const remaining = Math.max(0, policy.limit - count);
  const allowed = count <= policy.limit;
  const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((resetAt - Date.now()) / 1_000));

  if (!allowed) {
    logger.warn({ policy: policy.id, subject, count, limit: policy.limit }, 'rate limit exceeded');
  }

  return { allowed, limit: policy.limit, remaining, resetAt, retryAfterSeconds };
}

/** Consume budget and throw a 429 ApiError when exhausted. */
export async function enforceRateLimit(
  policy: RateLimitPolicy,
  subject: string,
): Promise<RateLimitResult> {
  const result = await checkRateLimit(policy, subject);
  if (!result.allowed) {
    throw ApiError.rateLimited(policy.message, result.retryAfterSeconds);
  }
  return result;
}

/** Drop a subject's counter. Used after a successful login so a legitimate user who
 *  fat-fingered their password a few times is not left throttled. */
export async function resetRateLimit(policy: RateLimitPolicy, subject: string): Promise<void> {
  const key = buildKey(policy, subject);
  await withRedis(
    async (client) => {
      await client.del(key);
    },
    () => {
      memoryStore().delete(key);
    },
  );
}

/** Test-only: wipe the in-process fallback store. */
export function clearMemoryRateLimits(): void {
  memoryStore().clear();
}
