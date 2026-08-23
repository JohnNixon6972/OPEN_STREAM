import { prisma } from '@gameroom/database';
import { pingRedis } from '@/server/redis';

/**
 * Liveness/readiness probe.
 *
 * Reports `degraded` (not failed) when Redis is down, because the app genuinely still
 * works without it — see server/redis.ts. `disabled` means REDIS_URL was never set, which
 * is a valid single-instance configuration rather than a fault.
 *
 * PostgreSQL being down IS fatal: there is no meaningful degraded mode for authentication,
 * so the endpoint returns 503 and a load balancer should stop sending traffic.
 */
export async function GET(): Promise<Response> {
  const [database, redis] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => 'ok' as const).catch(() => 'down' as const),
    pingRedis(),
  ]);

  const checks = { database, redis };
  const healthy = database === 'ok';

  return Response.json(
    { status: healthy ? 'ok' : 'error', checks },
    { status: healthy ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
