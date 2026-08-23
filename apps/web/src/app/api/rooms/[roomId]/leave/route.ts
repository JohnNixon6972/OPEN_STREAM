import { authedRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { hashIp } from '@/server/request';
import { leaveRoom } from '@/server/services/room-service';
import { markAbsent } from '@/server/presence';
import { recordAudit } from '@/server/audit';

type Params = { roomId: string };

/**
 * Give up membership entirely (distinct from disconnecting from the call, which needs no
 * server call at all — closing the WebRTC session is enough).
 */
export const POST = authedRoute<Params>(async ({ params, user, clientIp }) => {
  await leaveRoom(params.roomId, user.id);
  await markAbsent(params.roomId, user.id);

  await recordAudit({
    action: 'room.leave',
    actorId: user.id,
    roomId: params.roomId,
    ipHash: hashIp(clientIp),
    metadata: { permanent: true },
  });

  return jsonOk({ left: true });
});
