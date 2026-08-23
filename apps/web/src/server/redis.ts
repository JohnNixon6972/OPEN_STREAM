import 'server-only';
import Redis from 'ioredis';
import { getEnv } from './env';
import { log } from './logger';

/**
 * Redis connection.
 *
 * Redis holds ONLY ephemeral state: rate-limit counters and room presence. Nothing here
 * is durable — if Redis is wiped, users get a fresh rate-limit budget and presence
 * rebuilds itself from the next LiveKit webhook. That property is what lets the app fall
 * back to an in-process store when Redis is unreachable instead of refusing to serve.
 *
 * The fallback is genuinely degraded and says so: counters are per-process, so with more
 * than one app instance the effective rate limit is multiplied by the instance count.
 * Fine for `npm run dev`; docs/DEPLOYMENT.md requires Redis in production.
 */

const logger = log('redis');

type RedisState = {
  client: Redis | null;
  healthy: boolean;
  warned: boolean;
};

const globalForRedis = globalThis as unknown as { __gameroomRedis?: RedisState };

function state(): RedisState {
  if (!globalForRedis.__gameroomRedis) {
    globalForRedis.__gameroomRedis = { client: null, healthy: false, warned: false };
  }
  return globalForRedis.__gameroomRedis;
}

function connect(): Redis | null {
  const env = getEnv();
  if (!env.REDIS_URL) return null;

  const client = new Redis(env.REDIS_URL, {
    // Never let a Redis hiccup turn into a hung HTTP request. Two quick retries then
    // commands fail fast and the caller falls back to memory.
    maxRetriesPerRequest: 2,
    connectTimeout: 3_000,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy(times) {
      // Back off but never give up entirely: a restarted Redis should be picked up again.
      return Math.min(times * 500, 10_000);
    },
  });

  client.on('error', (error: Error) => {
    const s = state();
    s.healthy = false;
    if (!s.warned) {
      s.warned = true;
      logger.warn({ err: error.message }, 'Redis unavailable — falling back to in-process store');
    }
  });

  client.on('ready', () => {
    const s = state();
    s.healthy = true;
    s.warned = false;
    logger.info('Redis connected');
  });

  void client.connect().catch(() => {
    // The 'error' handler above already logged; swallow so this never becomes unhandled.
  });

  return client;
}

/** The shared client, or null when Redis is not configured. */
export function getRedis(): Redis | null {
  const s = state();
  if (s.client === null) {
    s.client = connect();
  }
  return s.client;
}

/** True when Redis is configured AND currently connected. */
export function isRedisHealthy(): boolean {
  const s = state();
  return s.client !== null && s.healthy && s.client.status === 'ready';
}

export type RedisHealth = 'ok' | 'degraded' | 'disabled';

/**
 * Actively probe Redis for the health endpoint.
 *
 * `isRedisHealthy()` alone is not good enough here: the connection is established lazily
 * on first use, so a health check that only inspects cached state reports "degraded" on a
 * perfectly healthy system until some unrelated request happens to touch Redis. Calling
 * getRedis() kicks off the connection, and a real PING is the only honest answer.
 */
export async function pingRedis(): Promise<RedisHealth> {
  const client = getRedis();
  if (!client) return 'disabled';

  try {
    // A short race: a health endpoint must never hang waiting on a dead dependency.
    const result = await Promise.race([
      client.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('ping timed out')), 1_500),
      ),
    ]);
    return result === 'PONG' ? 'ok' : 'degraded';
  } catch {
    return 'degraded';
  }
}

/**
 * Run a Redis operation, falling back to a local computation if Redis is not usable.
 * Centralising this means no call site has to think about degraded mode.
 */
export async function withRedis<T>(
  operation: (client: Redis) => Promise<T>,
  fallback: () => T | Promise<T>,
): Promise<T> {
  const client = getRedis();
  if (!client || !isRedisHealthy()) return fallback();
  try {
    return await operation(client);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Redis command failed — using fallback',
    );
    return fallback();
  }
}
