import { RATE_LIMITS } from '@gameroom/config';
import { authedRoute, publicRoute } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashIp } from '@/server/request';
import { previewInvite, redeemInvite } from '@/server/services/invite-service';
import { recordAudit } from '@/server/audit';

type Params = { code: string };

/**
 * Preview an invite without consuming it.
 *
 * Public on purpose: someone who has been sent a link needs to see what they are joining
 * before they create an account. The response is deliberately thin — room name and
 * member counts only, never the member list or the room id.
 */
export const GET = publicRoute<Params>(async ({ params, user }) => {
  return jsonOk(await previewInvite(params.code, user?.id ?? null));
});

/** Redeem an invite: become a member of the room. */
export const POST = authedRoute<Params>(async ({ params, user, clientIp }) => {
  await enforceRateLimit(RATE_LIMITS.inviteRedeem, clientIp);

  const result = await redeemInvite(params.code, user.id);

  if (!result.alreadyMember) {
    await recordAudit({
      action: 'invite.redeem',
      actorId: user.id,
      roomId: result.roomId,
      ipHash: hashIp(clientIp),
      metadata: { inviteId: result.inviteId },
    });
  }

  return jsonOk({
    roomId: result.roomId,
    roomName: result.roomName,
    alreadyMember: result.alreadyMember,
  });
});
