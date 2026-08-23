import 'server-only';
import { prisma, newBanId, RoomRole } from '@gameroom/database';
import type { KickMemberInput } from '@/lib/schemas';
import { ApiError } from '../api/errors';
import { log } from '../logger';
import { markAbsent } from '../presence';
import { disconnectParticipant } from '../livekit/client';
import { requireRoomAccess } from './room-service';
import { canRemoveMember, canModerate } from './permissions';

const logger = log('members');

export interface RemoveMemberResult {
  roomId: string;
  targetUserId: string;
  banned: boolean;
}

/**
 * Remove a member, optionally banning them.
 *
 * Order matters: the database row is deleted FIRST, then LiveKit is told to disconnect
 * them. If the LiveKit call fails, the user is already no longer a member and their next
 * token request will be refused — so the worst case is that they linger in the media
 * session until it drops, rather than retaining permanent access. Doing it the other way
 * round would leave a window where they could immediately reconnect.
 */
export async function removeMember(
  roomId: string,
  actorId: string,
  targetUserId: string,
  input: KickMemberInput,
): Promise<RemoveMemberResult> {
  const { room, access } = await requireRoomAccess(roomId, actorId);

  if (!canModerate(access)) {
    throw ApiError.forbidden('You do not have permission to remove people from this room.');
  }

  const target = await prisma.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId: targetUserId } },
  });
  if (!target) throw ApiError.notFound('That person is not in this room.');

  if (!canRemoveMember(access, target.role, targetUserId)) {
    if (targetUserId === actorId) {
      throw ApiError.badRequest('Use "Leave room" to remove yourself.');
    }
    if (target.role === RoomRole.OWNER) {
      throw ApiError.forbidden('The room owner cannot be removed.');
    }
    throw ApiError.forbidden('You cannot remove someone with that role.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.roomMember.delete({ where: { id: target.id } });

    if (input.ban) {
      await tx.roomBan.upsert({
        where: { roomId_userId: { roomId, userId: targetUserId } },
        create: {
          id: newBanId(),
          roomId,
          userId: targetUserId,
          bannedById: actorId,
          reason: input.reason ?? null,
        },
        update: { bannedById: actorId, reason: input.reason ?? null },
      });
    }
  });

  await markAbsent(roomId, targetUserId);
  await disconnectParticipant(room.livekitRoom, targetUserId);

  logger.info({ roomId, actorId, targetUserId, banned: input.ban }, 'member removed');
  return { roomId, targetUserId, banned: input.ban };
}

/** Lift a ban. The user still needs a valid invite to come back. */
export async function unbanUser(
  roomId: string,
  actorId: string,
  targetUserId: string,
): Promise<void> {
  const { access } = await requireRoomAccess(roomId, actorId);
  if (!canModerate(access)) {
    throw ApiError.forbidden('You do not have permission to manage bans in this room.');
  }

  const result = await prisma.roomBan.deleteMany({ where: { roomId, userId: targetUserId } });
  if (result.count === 0) throw ApiError.notFound('That person is not banned.');

  logger.info({ roomId, actorId, targetUserId }, 'ban lifted');
}

export async function listBans(roomId: string, actorId: string) {
  const { access } = await requireRoomAccess(roomId, actorId);
  if (!canModerate(access)) {
    throw ApiError.forbidden('You do not have permission to see bans in this room.');
  }

  const bans = await prisma.roomBan.findMany({
    where: { roomId },
    orderBy: { createdAt: 'desc' },
    include: { user: { select: { id: true, username: true, avatarUrl: true } } },
  });

  return bans.map((ban) => ({
    id: ban.id,
    user: { id: ban.user.id, username: ban.user.username, avatarUrl: ban.user.avatarUrl },
    reason: ban.reason,
    createdAt: ban.createdAt.toISOString(),
  }));
}
