import { RATE_LIMITS } from '@gameroom/config';
import { livekitTokenSchema } from '@/lib/schemas';
import { authedRoute, parseBody } from '@/server/api/handler';
import { jsonOk } from '@/server/api/responses';
import { ApiError } from '@/server/api/errors';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashIp } from '@/server/request';
import { loadRoomAccess } from '@/server/services/room-service';
import { canPublishMedia, isMember } from '@/server/services/permissions';
import { redeemInvite } from '@/server/services/invite-service';
import { ensureRoom } from '@/server/livekit/client';
import { createLiveKitToken } from '@/server/livekit/token';
import { markPresent } from '@/server/presence';
import { recordAudit } from '@/server/audit';
import { log } from '@/server/logger';

const logger = log('livekit-token');

/**
 * Mint a LiveKit access token.
 *
 * THIS IS THE SECURITY BOUNDARY FOR THE ENTIRE MEDIA LAYER. Once a token is issued the
 * application server is out of the loop — the browser talks straight to the SFU. So every
 * question about whether this person may be in this room has to be answered here, from
 * the database, on every single request. Nothing the client sends is trusted beyond the
 * room id and an optional invite code, both of which are re-validated server-side.
 *
 * The checks, in order:
 *   1. Authenticated?                     (authedRoute)
 *   2. Within their token-request budget? (rate limit — stops join-storm abuse)
 *   3. Does the room exist?
 *   4. Are they banned from it?
 *   5. Are they a member — or do they hold a valid invite that makes them one?
 *
 * Only then is the secret used to sign anything.
 */
export const POST = authedRoute(async ({ request, user, clientIp }) => {
  await enforceRateLimit(RATE_LIMITS.livekitToken, user.id);

  const input = await parseBody(request, livekitTokenSchema);

  let result = await loadRoomAccess(input.roomId, user.id);

  // Not a member yet, but carrying an invite: redeem it now so a user can follow a link
  // straight into a call without a separate "join" round-trip. redeemInvite performs the
  // full validity check (revoked / expired / exhausted / banned / room full).
  if (input.inviteCode && (!result || !isMember(result.access))) {
    await redeemInvite(input.inviteCode, user.id);
    result = await loadRoomAccess(input.roomId, user.id);
  }

  if (!result) {
    await recordAudit({
      action: 'livekit.token_denied',
      actorId: user.id,
      roomId: input.roomId,
      ipHash: hashIp(clientIp),
      metadata: { reason: 'room_not_found' },
    });
    // 404, not 403 — do not confirm that a room with this id exists.
    throw ApiError.notFound('That room does not exist.');
  }

  const { room, access } = result;

  if (access.isBanned) {
    await recordAudit({
      action: 'livekit.token_denied',
      actorId: user.id,
      roomId: room.id,
      ipHash: hashIp(clientIp),
      metadata: { reason: 'banned' },
    });
    throw ApiError.forbidden('You have been removed from this room.');
  }

  if (!isMember(access)) {
    await recordAudit({
      action: 'livekit.token_denied',
      actorId: user.id,
      roomId: room.id,
      ipHash: hashIp(clientIp),
      metadata: { reason: 'not_a_member' },
    });
    throw ApiError.notFound('That room does not exist.');
  }

  // Push our participant ceiling down to the SFU so IT enforces capacity. Doing this
  // check in the app would race: two people could both pass an application-level count
  // and then both connect.
  await ensureRoom(room.livekitRoom, { maxParticipants: room.maxParticipants });

  const token = await createLiveKitToken({
    subject: { userId: user.id, username: user.username, avatarUrl: user.avatarUrl },
    livekitRoom: room.livekitRoom,
    maxParticipants: room.maxParticipants,
    canPublish: canPublishMedia(access),
  });

  // Optimistic presence so the UI updates immediately. The LiveKit webhook and the
  // client heartbeat both correct this; the Redis TTL cleans it up if they never connect.
  await markPresent(room.id, user.id);

  await recordAudit({
    action: 'livekit.token_issued',
    actorId: user.id,
    roomId: room.id,
    ipHash: hashIp(clientIp),
  });

  logger.info({ roomId: room.id, userId: user.id }, 'livekit token issued');

  return jsonOk(token);
});
