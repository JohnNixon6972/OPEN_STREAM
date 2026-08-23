import 'server-only';
import { ROOM } from '@gameroom/config';
import { prisma, newRoomId, newMemberId, RoomRole, type Room } from '@gameroom/database';
import type { CreateRoomInput, UpdateRoomInput } from '@/lib/schemas';
import type { RoomDetailDto, RoomSummaryDto, RoomMemberDto, UserDto } from '@/types/api';
import { ApiError } from '../api/errors';
import { getPresenceCounts, getRoomPresence, clearRoomPresence } from '../presence';
import { log } from '../logger';
import { canManageRoom, canModerate, isOwner, type RoomAccess } from './permissions';

const logger = log('rooms');

/** LiveKit room names must be stable and unique; derive them from the room id. */
export function livekitRoomName(roomId: string): string {
  return `gr_${roomId}`;
}

function toUserDto(user: { id: string; username: string; avatarUrl: string | null }): UserDto {
  return { id: user.id, username: user.username, avatarUrl: user.avatarUrl };
}

/**
 * Load a user's relationship to a room.
 *
 * Returns null when the room does not exist. Callers treat "not a member" the same as
 * "does not exist" when responding, so a stranger probing room ids cannot tell the
 * difference — see requireRoomAccess.
 */
export async function loadRoomAccess(
  roomId: string,
  userId: string,
): Promise<{ room: Room; access: RoomAccess } | null> {
  const room = await prisma.room.findUnique({
    where: { id: roomId },
    include: {
      members: { where: { userId }, select: { role: true } },
      bans: { where: { userId }, select: { id: true } },
    },
  });

  if (!room) return null;

  const access: RoomAccess = {
    role: room.members[0]?.role ?? null,
    isBanned: room.bans.length > 0,
    ownerId: room.ownerId,
    userId,
  };

  return { room, access };
}

/**
 * Load a room the user is allowed to see, or throw.
 *
 * A non-member gets 404, not 403. Returning 403 would confirm that a room with that id
 * exists, which is exactly the information a private-by-default product should not leak.
 */
export async function requireRoomAccess(
  roomId: string,
  userId: string,
): Promise<{ room: Room; access: RoomAccess }> {
  const result = await loadRoomAccess(roomId, userId);
  if (!result) throw ApiError.notFound('That room does not exist.');

  if (result.access.isBanned) {
    throw ApiError.forbidden('You have been removed from this room.');
  }
  if (result.access.role === null) {
    throw ApiError.notFound('That room does not exist.');
  }
  return result;
}

export async function createRoom(ownerId: string, input: CreateRoomInput): Promise<Room> {
  const ownedCount = await prisma.room.count({ where: { ownerId } });
  if (ownedCount >= ROOM.maxRoomsPerUser) {
    throw ApiError.conflict(
      `You already own ${ROOM.maxRoomsPerUser} rooms. Delete one before creating another.`,
    );
  }

  const roomId = newRoomId();

  // Room and owner membership must appear together — a room whose owner is not a member
  // would be unmanageable and invisible on their own dashboard.
  const room = await prisma.$transaction(async (tx) => {
    const created = await tx.room.create({
      data: {
        id: roomId,
        name: input.name,
        ownerId,
        maxParticipants: input.maxParticipants,
        isPrivate: true,
        livekitRoom: livekitRoomName(roomId),
      },
    });

    await tx.roomMember.create({
      data: { id: newMemberId(), roomId: created.id, userId: ownerId, role: RoomRole.OWNER },
    });

    return created;
  });

  logger.info({ roomId: room.id, ownerId }, 'room created');
  return room;
}

/** Every room the user belongs to, most recently used first. */
export async function listRoomsForUser(userId: string): Promise<RoomSummaryDto[]> {
  const memberships = await prisma.roomMember.findMany({
    where: { userId },
    orderBy: { lastSeenAt: 'desc' },
    include: {
      room: {
        include: { _count: { select: { members: true } } },
      },
    },
  });

  const roomIds = memberships.map((membership) => membership.roomId);
  const online = await getPresenceCounts(roomIds);

  return memberships.map((membership) => ({
    id: membership.room.id,
    name: membership.room.name,
    role: membership.role,
    memberCount: membership.room._count.members,
    onlineCount: online[membership.roomId] ?? 0,
    maxParticipants: membership.room.maxParticipants,
    isOwner: membership.room.ownerId === userId,
    createdAt: membership.room.createdAt.toISOString(),
    lastSeenAt: membership.lastSeenAt.toISOString(),
  }));
}

export async function getRoomDetail(roomId: string, userId: string): Promise<RoomDetailDto> {
  const { access } = await requireRoomAccess(roomId, userId);

  const room = await prisma.room.findUniqueOrThrow({
    where: { id: roomId },
    include: {
      owner: { select: { id: true, username: true, avatarUrl: true } },
      members: {
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        include: { user: { select: { id: true, username: true, avatarUrl: true } } },
      },
    },
  });

  const presentIds = new Set(await getRoomPresence(roomId));

  const members: RoomMemberDto[] = room.members.map((member) => ({
    id: member.id,
    user: toUserDto(member.user),
    role: member.role,
    joinedAt: member.joinedAt.toISOString(),
    isOnline: presentIds.has(member.userId),
  }));

  return {
    id: room.id,
    name: room.name,
    maxParticipants: room.maxParticipants,
    isPrivate: room.isPrivate,
    createdAt: room.createdAt.toISOString(),
    owner: toUserDto(room.owner),
    role: access.role ?? RoomRole.MEMBER,
    isOwner: isOwner(access),
    canModerate: canModerate(access),
    members,
    onlineCount: presentIds.size,
  };
}

export async function updateRoom(
  roomId: string,
  userId: string,
  input: UpdateRoomInput,
): Promise<Room> {
  const { room, access } = await requireRoomAccess(roomId, userId);
  if (!canManageRoom(access)) {
    throw ApiError.forbidden('Only the room owner can change these settings.');
  }

  if (input.maxParticipants !== undefined) {
    const memberCount = await prisma.roomMember.count({ where: { roomId } });
    if (input.maxParticipants < memberCount) {
      throw ApiError.conflict(
        `This room already has ${memberCount} members. Remove someone first, or pick a higher limit.`,
      );
    }
  }

  const updated = await prisma.room.update({
    where: { id: room.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.maxParticipants !== undefined ? { maxParticipants: input.maxParticipants } : {}),
    },
  });

  logger.info({ roomId, userId }, 'room updated');
  return updated;
}

export async function deleteRoom(roomId: string, userId: string): Promise<Room> {
  const { room, access } = await requireRoomAccess(roomId, userId);
  if (!canManageRoom(access)) {
    throw ApiError.forbidden('Only the room owner can delete this room.');
  }

  // Members, invites and bans cascade via the schema's onDelete rules.
  await prisma.room.delete({ where: { id: room.id } });
  await clearRoomPresence(roomId);

  logger.info({ roomId, userId }, 'room deleted');
  return room;
}

export async function leaveRoom(roomId: string, userId: string): Promise<void> {
  const { access } = await requireRoomAccess(roomId, userId);
  if (isOwner(access)) {
    throw ApiError.conflict('You own this room. Delete it instead, or transfer ownership first.');
  }

  await prisma.roomMember.deleteMany({ where: { roomId, userId } });
  logger.info({ roomId, userId }, 'member left room');
}

/** Refresh a member's lastSeenAt. Called from LiveKit webhooks; best-effort. */
export async function touchMembership(roomId: string, userId: string): Promise<void> {
  await prisma.roomMember
    .updateMany({ where: { roomId, userId }, data: { lastSeenAt: new Date() } })
    .catch((error: unknown) => {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error), roomId },
        'failed to touch membership',
      );
    });
}

export async function countMembers(roomId: string): Promise<number> {
  return prisma.roomMember.count({ where: { roomId } });
}
