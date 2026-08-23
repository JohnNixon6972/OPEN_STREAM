import { PrismaClient } from '@prisma/client';

/**
 * Prisma client singleton.
 *
 * Next.js hot-reloads server modules on every edit in development, which would otherwise
 * open a brand-new connection pool each time until PostgreSQL refuses new connections.
 * Stashing the instance on globalThis survives module re-evaluation. In production the
 * module is evaluated once, so the global is never used.
 */

const globalForPrisma = globalThis as unknown as { __gameroomPrisma?: PrismaClient };

function createClient(): PrismaClient {
  return new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? [
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
          ]
        : [{ emit: 'stdout', level: 'error' }],
  });
}

export const prisma: PrismaClient = globalForPrisma.__gameroomPrisma ?? createClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__gameroomPrisma = prisma;
}

export type { PrismaClient };
