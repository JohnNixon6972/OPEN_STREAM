import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Two test projects with different requirements:
 *
 *   unit        pure logic — codec policy, the adaptive controller, password hashing,
 *               validation schemas, permissions. No database, no network, runs anywhere.
 *               This is what `npm test` runs.
 *
 *   integration the service layer against a REAL PostgreSQL. Requires
 *               `docker compose up -d postgres` and a migrated database. Kept separate so
 *               a contributor without Docker can still run the suite that matters most.
 *
 * `server-only` is aliased to an empty module. That package deliberately throws when
 * imported outside a React Server Components graph, which is exactly what protects the
 * server modules in production — but it also means a plain Node test runner cannot import
 * them at all. Stubbing it is the standard workaround and costs nothing: the guarantee is
 * enforced at build time by Next, not at test time.
 */

const serverOnlyStub = path.resolve(import.meta.dirname, 'tests/stubs/server-only.ts');

const shared = {
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      'server-only': serverOnlyStub,
    },
  },
};

export default defineConfig({
  ...shared,
  test: {
    projects: [
      {
        ...shared,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['./tests/unit/setup.ts'],
        },
      },
      {
        ...shared,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['./tests/integration/setup.ts'],
          // The suites share one database and truncate between files; running them in
          // parallel would have them delete each other's fixtures.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
