import path from 'node:path';
import { afterAll, beforeEach } from 'vitest';
import { prisma } from '@gameroom/database';

/**
 * Integration test harness.
 *
 * These tests run against a REAL PostgreSQL — the one from `docker compose up -d
 * postgres` — because the behaviour most worth testing here is precisely the behaviour a
 * mock would fake away: unique constraints, cascading deletes, and the conditional
 * UPDATE that makes invite redemption race-free.
 *
 * Every test starts from an empty database. TRUNCATE ... CASCADE is used rather than
 * per-table deletes so foreign keys cannot dictate an ordering, and RESTART IDENTITY
 * keeps sequences from drifting across runs.
 */

// The repo keeps one .env at the root; Vitest does not load it automatically.
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../../.env'));
} catch {
  // Falls through to whatever is already in the environment (CI).
}

// NODE_ENV is already 'test' — Vitest sets it, and @types/node marks it read-only.
// Override rather than default: the repo .env sets LOG_LEVEL=debug for development.
process.env.LOG_LEVEL = 'silent';
// Exercise the in-process rate limiter rather than requiring Redis for tests.
delete process.env.REDIS_URL;

if (!process.env.DATABASE_URL) {
  throw new Error(
    'Integration tests need DATABASE_URL. Run `docker compose up -d postgres && npm run db:deploy` first.',
  );
}

const TABLES = ['AuditLog', 'RoomBan', 'Invite', 'RoomMember', 'Session', 'Room', 'User'];

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE;`,
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});
