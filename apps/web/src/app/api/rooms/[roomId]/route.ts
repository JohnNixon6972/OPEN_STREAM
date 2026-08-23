import { updateRoomSchema } from '@/lib/schemas';
import { authedRoute, parseBody } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { hashIp } from '@/server/request';
import { deleteRoom, getRoomDetail, updateRoom } from '@/server/services/room-service';
import { destroyRoom } from '@/server/livekit/client';
import { recordAudit } from '@/server/audit';

type Params = { roomId: string };

export const GET = authedRoute<Params>(async ({ params, user }) => {
  return jsonOk(await getRoomDetail(params.roomId, user.id));
});

export const PATCH = authedRoute<Params>(async ({ request, params, user, clientIp }) => {
  const input = await parseBody(request, updateRoomSchema);
  const room = await updateRoom(params.roomId, user.id, input);

  await recordAudit({
    action: 'room.rename',
    actorId: user.id,
    roomId: room.id,
    ipHash: hashIp(clientIp),
    metadata: { name: room.name, maxParticipants: room.maxParticipants },
  });

  return jsonOk({
    id: room.id,
    name: room.name,
    maxParticipants: room.maxParticipants,
  });
});

export const DELETE = authedRoute<Params>(async ({ params, user, clientIp }) => {
  const room = await deleteRoom(params.roomId, user.id);

  // Tear down the media room too, which disconnects anyone still in the call. Best-effort:
  // the application room is already gone, so nobody can obtain a new token for it.
  await destroyRoom(room.livekitRoom);

  await recordAudit({
    action: 'room.delete',
    actorId: user.id,
    roomId: room.id,
    ipHash: hashIp(clientIp),
    metadata: { name: room.name },
  });

  return jsonOk({ id: room.id, deleted: true });
});
