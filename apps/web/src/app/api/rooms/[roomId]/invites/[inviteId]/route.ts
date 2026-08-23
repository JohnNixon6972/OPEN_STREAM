import { authedRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { hashIp } from '@/server/request';
import { revokeInvite } from '@/server/services/invite-service';
import { recordAudit } from '@/server/audit';

type Params = { roomId: string; inviteId: string };

export const DELETE = authedRoute<Params>(async ({ params, user, clientIp }) => {
  await revokeInvite(params.roomId, params.inviteId, user.id);

  await recordAudit({
    action: 'invite.revoke',
    actorId: user.id,
    roomId: params.roomId,
    ipHash: hashIp(clientIp),
    metadata: { inviteId: params.inviteId },
  });

  return jsonOk({ revoked: true });
});
