import { RATE_LIMITS } from '@gameroom/config';
import { createRoomSchema } from '@/lib/schemas';
import { authedRoute, parseBody } from '@/server/api/handler';
import { jsonCreated, jsonOk } from '@/server/api/responses';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashIp } from '@/server/request';
import { createRoom, listRoomsForUser } from '@/server/services/room-service';
import { recordAudit } from '@/server/audit';

export const GET = authedRoute(async ({ user }) => {
  return jsonOk(await listRoomsForUser(user.id));
});

export const POST = authedRoute(async ({ request, user, clientIp }) => {
  await enforceRateLimit(RATE_LIMITS.roomCreate, user.id);

  const input = await parseBody(request, createRoomSchema);
  const room = await createRoom(user.id, input);

  await recordAudit({
    action: 'room.create',
    actorId: user.id,
    roomId: room.id,
    ipHash: hashIp(clientIp),
  });

  return jsonCreated({
    id: room.id,
    name: room.name,
    maxParticipants: room.maxParticipants,
    createdAt: room.createdAt.toISOString(),
  });
});
