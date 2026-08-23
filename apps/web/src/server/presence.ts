import 'server-only';
import { PRESENCE } from '@gameroom/config';
import { withRedis } from './redis';

/**
 * Room presence — who is connected RIGHT NOW.
 *
 * This is intentionally not in PostgreSQL. Presence is high-churn, worthless once stale,
 * and must survive an ungraceful server death without leaving ghosts in a room. A Redis
 * sorted set keyed by room, scored by last-seen timestamp, gives all three properties:
 * reads prune anything older than the TTL, so a crashed process's entries evaporate on
 * their own rather than needing a cleanup job.
 *
 * Source of truth for *media* presence is still LiveKit itself; this mirror exists so the
 * dashboard can show "5 online" without opening a WebRTC connection to every room.
 */

const TTL_MS = PRESENCE.keyTtlSeconds * 1_000;

type MemoryPresence = Map<string, Map<string, number>>;
const globalForPresence = globalThis as unknown as { __gameroomPresence?: MemoryPresence };

function memory(): MemoryPresence {
  if (!globalForPresence.__gameroomPresence) globalForPresence.__gameroomPresence = new Map();
  return globalForPresence.__gameroomPresence;
}

function key(roomId: string): string {
  return `presence:room:${roomId}`;
}

function memoryRoom(roomId: string): Map<string, number> {
  const store = memory();
  let room = store.get(roomId);
  if (!room) {
    room = new Map();
    store.set(roomId, room);
  }
  return room;
}

function pruneMemory(room: Map<string, number>): void {
  const cutoff = Date.now() - TTL_MS;
  for (const [userId, seenAt] of room) {
    if (seenAt < cutoff) room.delete(userId);
  }
}

/** Record that a user is currently connected to a room (idempotent, refreshes TTL). */
export async function markPresent(roomId: string, userId: string): Promise<void> {
  const now = Date.now();
  await withRedis(
    async (client) => {
      await client
        .multi()
        .zadd(key(roomId), now, userId)
        // The whole set expires if the room goes quiet, so empty rooms cost nothing.
        .expire(key(roomId), PRESENCE.keyTtlSeconds * 4)
        .exec();
    },
    () => {
      memoryRoom(roomId).set(userId, now);
    },
  );
}

export async function markAbsent(roomId: string, userId: string): Promise<void> {
  await withRedis(
    async (client) => {
      await client.zrem(key(roomId), userId);
    },
    () => {
      memoryRoom(roomId).delete(userId);
    },
  );
}

/** Remove every presence entry for a room (room deleted, or everyone kicked). */
export async function clearRoomPresence(roomId: string): Promise<void> {
  await withRedis(
    async (client) => {
      await client.del(key(roomId));
    },
    () => {
      memory().delete(roomId);
    },
  );
}

/** User ids currently present in a room, stale entries removed. */
export async function getRoomPresence(roomId: string): Promise<string[]> {
  const cutoff = Date.now() - TTL_MS;
  return withRedis(
    async (client) => {
      await client.zremrangebyscore(key(roomId), 0, cutoff);
      return client.zrange(key(roomId), 0, -1);
    },
    () => {
      const room = memoryRoom(roomId);
      pruneMemory(room);
      return [...room.keys()];
    },
  );
}

/**
 * Live participant count for several rooms at once.
 * Batched with a pipeline so the dashboard costs one round-trip, not one per room.
 */
export async function getPresenceCounts(roomIds: string[]): Promise<Record<string, number>> {
  if (roomIds.length === 0) return {};
  const cutoff = Date.now() - TTL_MS;

  return withRedis(
    async (client) => {
      const pipeline = client.pipeline();
      for (const roomId of roomIds) {
        pipeline.zremrangebyscore(key(roomId), 0, cutoff);
        pipeline.zcard(key(roomId));
      }
      const results = await pipeline.exec();
      const counts: Record<string, number> = {};
      roomIds.forEach((roomId, index) => {
        // Two commands per room; the count is the second of each pair.
        const raw = results?.[index * 2 + 1]?.[1];
        counts[roomId] = typeof raw === 'number' ? raw : 0;
      });
      return counts;
    },
    () => {
      const counts: Record<string, number> = {};
      for (const roomId of roomIds) {
        const room = memoryRoom(roomId);
        pruneMemory(room);
        counts[roomId] = room.size;
      }
      return counts;
    },
  );
}

/** Test-only. */
export function clearMemoryPresence(): void {
  memory().clear();
}
