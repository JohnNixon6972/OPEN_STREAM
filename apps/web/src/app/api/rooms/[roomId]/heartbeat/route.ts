import { authedRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { requireRoomAccess, touchMembership } from '@/server/services/room-service';
import { markPresent, getRoomPresence } from '@/server/presence';

type Params = { roomId: string };

/**
 * Client presence heartbeat.
 *
 * Belt and braces alongside LiveKit webhooks. Webhooks are the better signal — they see
 * ungraceful disconnects that a browser never reports — but they require LiveKit to be
 * able to reach this app, which is not true in every self-hosted network (LiveKit behind
 * NAT, app on a private network, webhook URL misconfigured). The heartbeat means presence
 * still works in those deployments, at the cost of one small request every 30 seconds
 * while someone is actually in a call.
 *
 * Presence keys carry a 90-second TTL, so missing three heartbeats is enough to disappear.
 */
export const POST = authedRoute<Params>(async ({ params, user }) => {
  await requireRoomAccess(params.roomId, user.id);
  await markPresent(params.roomId, user.id);
  await touchMembership(params.roomId, user.id);

  return jsonOk({ online: await getRoomPresence(params.roomId) });
});
