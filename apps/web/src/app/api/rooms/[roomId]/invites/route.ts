import { RATE_LIMITS } from '@gameroom/config';
import { createInviteSchema } from '@/lib/schemas';
import { authedRoute, parseBody } from '@/server/api/handler';
import { jsonCreated, jsonOk } from '@/server/api/responses';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashIp } from '@/server/request';
import { createInvite, listInvites } from '@/server/services/invite-service';
import { recordAudit } from '@/server/audit';

type Params = { roomId: string };

export const GET = authedRoute<Params>(async ({ params, user }) => {
  return jsonOk(await listInvites(params.roomId, user.id));
});

export const POST = authedRoute<Params>(async ({ request, params, user, clientIp }) => {
  await enforceRateLimit(RATE_LIMITS.inviteCreate, user.id);

  const body = await parseBody(request, createInviteSchema);
  const invite = await createInvite(params.roomId, user.id, body);

  await recordAudit({
    action: 'invite.create',
    actorId: user.id,
    roomId: params.roomId,
    ipHash: hashIp(clientIp),
    // The invite id, never the code — the code is a bearer credential.
    metadata: { inviteId: invite.id, maxUses: invite.maxUses, expiresAt: invite.expiresAt },
  });

  return jsonCreated(invite);
});
