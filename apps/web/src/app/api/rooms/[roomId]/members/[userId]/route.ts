import { kickMemberSchema } from '@/lib/schemas';
import { authedRoute, parseBody } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { ApiError } from '@/server/api/errors';
import { hashIp } from '@/server/request';
import { removeMember, unbanUser } from '@/server/services/member-service';
import { recordAudit } from '@/server/audit';

type Params = { roomId: string; userId: string };

/**
 * Remove a participant, optionally banning them.
 *
 * DELETE carries a body here, which is unusual but correct: `ban` and `reason` are
 * parameters of the removal, not a separate resource, and inventing a POST /kick endpoint
 * would obscure that this deletes a membership.
 */
export const DELETE = authedRoute<Params>(async ({ request, params, user, clientIp }) => {
  // A DELETE may legitimately have no body; treat that as the default (kick, no ban).
  const contentLength = request.headers.get('content-length');
  const input =
    contentLength && contentLength !== '0'
      ? await parseBody(request, kickMemberSchema)
      : kickMemberSchema.parse({});

  const result = await removeMember(params.roomId, user.id, params.userId, input);

  await recordAudit({
    action: result.banned ? 'room.ban' : 'room.kick',
    actorId: user.id,
    roomId: params.roomId,
    targetUserId: params.userId,
    ipHash: hashIp(clientIp),
    ...(input.reason ? { metadata: { reason: input.reason } } : {}),
  });

  return jsonOk(result);
});

/** Lift a ban. */
export const POST = authedRoute<Params>(async ({ request, params, user }) => {
  const url = new URL(request.url);
  if (url.searchParams.get('action') !== 'unban') {
    throw ApiError.badRequest('Unsupported action.');
  }

  await unbanUser(params.roomId, user.id, params.userId);
  return jsonOk({ unbanned: true });
});
