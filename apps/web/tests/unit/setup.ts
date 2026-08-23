/**
 * Minimal environment for unit tests.
 *
 * The server modules validate their environment on first use (see src/server/env.ts).
 * Unit tests never touch PostgreSQL, Redis or LiveKit, but the schema still has to be
 * satisfiable — so we provide obviously-fake values. REDIS_URL is deliberately absent,
 * which exercises the in-process fallback path in the rate limiter.
 */
// NODE_ENV is set to 'test' by Vitest itself and is read-only in @types/node.
process.env.DATABASE_URL ??= 'postgresql://unit:unit@localhost:5432/unit?schema=public';
process.env.AUTH_SECRET ??= 'unit-test-secret-that-is-at-least-32-characters-long';
process.env.LIVEKIT_URL ??= 'ws://localhost:7880';
process.env.LIVEKIT_API_KEY ??= 'unittestkey';
process.env.LIVEKIT_API_SECRET ??= 'unit-test-livekit-secret-value-32-chars';
process.env.NEXT_PUBLIC_APP_URL ??= 'http://localhost:3000';
// Keep test output readable: the rate-limit suite deliberately trips warn-level logs.
process.env.LOG_LEVEL ??= 'silent';
delete process.env.REDIS_URL;
delete process.env.RATE_LIMIT_DISABLED;
