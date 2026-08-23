import { beforeEach, describe, expect, it } from 'vitest';
import type { RateLimitPolicy } from '@gameroom/config';
import {
  checkRateLimit,
  clearMemoryRateLimits,
  enforceRateLimit,
  resetRateLimit,
} from '@/server/rate-limit';
import { isApiError } from '@/server/api/errors';

/**
 * Exercises the in-process fallback (no REDIS_URL is set for unit tests). The Redis path
 * runs the same arithmetic through a MULTI; what matters here is the POLICY behaviour —
 * that the Nth request is refused, that the window is per-subject, and that a 429 carries
 * a usable Retry-After.
 */

const policy: RateLimitPolicy = {
  id: 'test:policy',
  keyKind: 'ip',
  limit: 3,
  windowSeconds: 60,
  message: 'Slow down.',
};

describe('checkRateLimit', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  it('allows requests up to the limit', async () => {
    for (let i = 0; i < policy.limit; i += 1) {
      const result = await checkRateLimit(policy, 'subject-a');
      expect(result.allowed).toBe(true);
    }
  });

  it('refuses the request after the limit', async () => {
    for (let i = 0; i < policy.limit; i += 1) await checkRateLimit(policy, 'subject-a');
    const result = await checkRateLimit(policy, 'subject-a');
    expect(result.allowed).toBe(false);
  });

  it('counts down remaining accurately', async () => {
    expect((await checkRateLimit(policy, 'subject-a')).remaining).toBe(2);
    expect((await checkRateLimit(policy, 'subject-a')).remaining).toBe(1);
    expect((await checkRateLimit(policy, 'subject-a')).remaining).toBe(0);
  });

  it('never reports negative remaining once exhausted', async () => {
    for (let i = 0; i < policy.limit + 5; i += 1) await checkRateLimit(policy, 'subject-a');
    expect((await checkRateLimit(policy, 'subject-a')).remaining).toBe(0);
  });

  it('keeps separate budgets per subject', async () => {
    for (let i = 0; i < policy.limit; i += 1) await checkRateLimit(policy, 'subject-a');
    expect((await checkRateLimit(policy, 'subject-a')).allowed).toBe(false);
    // A different IP/user is unaffected — otherwise one abuser locks out everyone.
    expect((await checkRateLimit(policy, 'subject-b')).allowed).toBe(true);
  });

  it('keeps separate budgets per policy', async () => {
    const other: RateLimitPolicy = { ...policy, id: 'test:other' };
    for (let i = 0; i < policy.limit; i += 1) await checkRateLimit(policy, 'subject-a');
    expect((await checkRateLimit(other, 'subject-a')).allowed).toBe(true);
  });

  it('reports a reset time inside the window', async () => {
    const result = await checkRateLimit(policy, 'subject-a');
    expect(result.resetAt).toBeGreaterThan(Date.now());
    expect(result.resetAt).toBeLessThanOrEqual(Date.now() + policy.windowSeconds * 1_000 + 50);
  });

  it('supplies a positive Retry-After only once blocked', async () => {
    const allowed = await checkRateLimit(policy, 'subject-a');
    expect(allowed.retryAfterSeconds).toBe(0);

    for (let i = 0; i < policy.limit; i += 1) await checkRateLimit(policy, 'subject-a');
    const blocked = await checkRateLimit(policy, 'subject-a');
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe('enforceRateLimit', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  it('is silent while under the limit', async () => {
    await expect(enforceRateLimit(policy, 'subject-a')).resolves.toBeTruthy();
  });

  it('throws a 429 ApiError carrying the policy message', async () => {
    for (let i = 0; i < policy.limit; i += 1) await enforceRateLimit(policy, 'subject-a');

    await expect(enforceRateLimit(policy, 'subject-a')).rejects.toThrow();

    try {
      await enforceRateLimit(policy, 'subject-a');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.status).toBe(429);
        expect(error.code).toBe('rate_limited');
        expect(error.message).toBe(policy.message);
        expect(error.retryAfterSeconds).toBeGreaterThan(0);
      }
    }
  });
});

describe('resetRateLimit', () => {
  beforeEach(() => {
    clearMemoryRateLimits();
  });

  it('gives a subject their full budget back', async () => {
    for (let i = 0; i < policy.limit; i += 1) await checkRateLimit(policy, 'subject-a');
    expect((await checkRateLimit(policy, 'subject-a')).allowed).toBe(false);

    // This is what a successful login does, so a user who fat-fingered their password a
    // few times is not left throttled.
    await resetRateLimit(policy, 'subject-a');
    expect((await checkRateLimit(policy, 'subject-a')).allowed).toBe(true);
  });
});
