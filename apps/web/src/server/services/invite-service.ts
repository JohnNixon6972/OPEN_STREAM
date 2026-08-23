import 'server-only';
import { INVITE } from '@gameroom/config';
import {
  prisma,
  newInviteId,
  newMemberId,
  randomToken,
  normalizeInviteCode,
  RoomRole,
  type Invite,
} from '@gameroom/database';
import type { CreateInviteInput } from '@/lib/schemas';
import type { InviteDto, InvitePreviewDto } from '@/types/api';
import { getAppUrl } from '../env';
import { ApiError } from '../api/errors';
import { log } from '../logger';
import { getPresenceCounts } from '../presence';
import { requireRoomAccess } from './room-service';
import { canManageRoom } from './permissions';

const logger = log('invites');

export function inviteUrl(code: string): string {
  return `${getAppUrl()}/invite/${code}`;
}

function isInviteLive(
  invite: Pick<Invite, 'revokedAt' | 'expiresAt' | 'maxUses' | 'useCount'>,
): boolean {
  if (invite.revokedAt !== null) return false;
  if (invite.expiresAt !== null && invite.expiresAt.getTime() <= Date.now()) return false;
  if (invite.maxUses !== null && invite.useCount >= invite.maxUses) return false;
  return true;
}

function toInviteDto(
  invite: Invite & { createdBy: { id: string; username: string; avatarUrl: string | null } },
): InviteDto {
  return {
    id: invite.id,
    code: invite.code,
    url: inviteUrl(invite.code),
    createdBy: {
      id: invite.createdBy.id,
      username: invite.createdBy.username,
      avatarUrl: invite.createdBy.avatarUrl,
    },
    expiresAt: invite.expiresAt?.toISOString() ?? null,
    maxUses: invite.maxUses,
    useCount: invite.useCount,
    revokedAt: invite.revokedAt?.toISOString() ?? null,
    isActive: isInviteLive(invite),
    createdAt: invite.createdAt.toISOString(),
  };
}

export async function createInvite(
  roomId: string,
  userId: string,
  input: CreateInviteInput,
): Promise<InviteDto> {
  const { access } = await requireRoomAccess(roomId, userId);
  if (!canManageRoom(access)) {
    throw ApiError.forbidden('Only the room owner can create invites.');
  }

  // Cap LIVE invites rather than total invites created: revoked and expired links should
  // not count against you, but an unbounded pile of working links for one room is exactly
  // the abuse vector §22 asks us to close.
  const liveCount = await prisma.invite.count({
    where: {
      roomId,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
  });
  if (liveCount >= INVITE.maxActivePerRoom) {
    throw ApiError.conflict(
      `This room already has ${INVITE.maxActivePerRoom} active invites. Revoke one first.`,
    );
  }

  const expiresAt =
    input.expiresInHours === null
      ? null
      : new Date(Date.now() + input.expiresInHours * 60 * 60 * 1_000);

  const invite = await prisma.invite.create({
    data: {
      id: newInviteId(),
      roomId,
      code: randomToken(INVITE.codeLength),
      createdById: userId,
      expiresAt,
      maxUses: input.maxUses,
    },
    include: { createdBy: { select: { id: true, username: true, avatarUrl: true } } },
  });

  // Note: the invite CODE is never logged — it is a bearer credential.
  logger.info({ roomId, userId, inviteId: invite.id }, 'invite created');
  return toInviteDto(invite);
}

export async function listInvites(roomId: string, userId: string): Promise<InviteDto[]> {
  const { access } = await requireRoomAccess(roomId, userId);
  if (!canManageRoom(access)) {
    throw ApiError.forbidden('Only the room owner can see invites.');
  }

  const invites = await prisma.invite.findMany({
    where: { roomId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { createdBy: { select: { id: true, username: true, avatarUrl: true } } },
  });

  return invites.map(toInviteDto);
}

export async function revokeInvite(
  roomId: string,
  inviteId: string,
  userId: string,
): Promise<void> {
  const { access } = await requireRoomAccess(roomId, userId);
  if (!canManageRoom(access)) {
    throw ApiError.forbidden('Only the room owner can revoke invites.');
  }

  const result = await prisma.invite.updateMany({
    where: { id: inviteId, roomId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  if (result.count === 0) {
    throw ApiError.notFound('That invite no longer exists.');
  }

  logger.info({ roomId, userId, inviteId }, 'invite revoked');
}

/**
 * Look up an invite without consuming it.
 *
 * Returns a *reason* rather than throwing, because "this link expired" is a normal
 * outcome that deserves a friendly page, not an error boundary.
 */
export async function previewInvite(
  rawCode: string,
  viewerId: string | null,
): Promise<InvitePreviewDto> {
  const code = normalizeInviteCode(rawCode);

  const invite = await prisma.invite.findUnique({
    where: { code },
    include: {
      room: { include: { _count: { select: { members: true } } } },
    },
  });

  if (!invite) {
    return { valid: false, reason: 'This invite link is not valid. Ask for a new one.' };
  }
  if (invite.revokedAt !== null) {
    return { valid: false, reason: 'This invite has been revoked by the room owner.' };
  }
  if (invite.expiresAt !== null && invite.expiresAt.getTime() <= Date.now()) {
    return { valid: false, reason: 'This invite link has expired. Ask for a new one.' };
  }
  if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
    return {
      valid: false,
      reason: 'This invite has already been used the maximum number of times.',
    };
  }

  let alreadyMember = false;
  if (viewerId) {
    const ban = await prisma.roomBan.findUnique({
      where: { roomId_userId: { roomId: invite.roomId, userId: viewerId } },
    });
    if (ban) {
      return { valid: false, reason: 'You cannot rejoin this room.' };
    }
    const membership = await prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: invite.roomId, userId: viewerId } },
    });
    alreadyMember = membership !== null;
  }

  const online = await getPresenceCounts([invite.roomId]);

  return {
    valid: true,
    roomName: invite.room.name,
    memberCount: invite.room._count.members,
    onlineCount: online[invite.roomId] ?? 0,
    alreadyMember,
  };
}

export interface RedeemedInvite {
  roomId: string;
  roomName: string;
  inviteId: string;
  alreadyMember: boolean;
}

/**
 * Consume an invite and join the room.
 *
 * The use-count increment is a conditional updateMany rather than a read-then-write, so
 * two people clicking the last remaining use of a link at the same moment cannot both
 * succeed — the database decides, not the application.
 *
 * An existing member re-following a link is a no-op that does NOT burn a use.
 */
export async function redeemInvite(rawCode: string, userId: string): Promise<RedeemedInvite> {
  const code = normalizeInviteCode(rawCode);

  const invite = await prisma.invite.findUnique({
    where: { code },
    include: { room: true },
  });

  if (!invite) throw ApiError.notFound('This invite link is not valid.');
  if (invite.revokedAt !== null) {
    throw ApiError.forbidden('This invite has been revoked by the room owner.');
  }
  if (invite.expiresAt !== null && invite.expiresAt.getTime() <= Date.now()) {
    throw ApiError.forbidden('This invite link has expired.');
  }

  const banned = await prisma.roomBan.findUnique({
    where: { roomId_userId: { roomId: invite.roomId, userId } },
  });
  if (banned) throw ApiError.forbidden('You cannot rejoin this room.');

  const existing = await prisma.roomMember.findUnique({
    where: { roomId_userId: { roomId: invite.roomId, userId } },
  });
  if (existing) {
    return {
      roomId: invite.roomId,
      roomName: invite.room.name,
      inviteId: invite.id,
      alreadyMember: true,
    };
  }

  const memberCount = await prisma.roomMember.count({ where: { roomId: invite.roomId } });
  if (memberCount >= invite.room.maxParticipants) {
    throw ApiError.conflict('This room is full.');
  }

  await prisma.$transaction(async (tx) => {
    // Atomically claim a use. `maxUses: null` means unlimited, so the guard is only
    // applied when a ceiling exists.
    const claimed = await tx.invite.updateMany({
      where:
        invite.maxUses === null
          ? { id: invite.id, revokedAt: null }
          : { id: invite.id, revokedAt: null, useCount: { lt: invite.maxUses } },
      data: { useCount: { increment: 1 } },
    });

    if (claimed.count === 0) {
      throw ApiError.forbidden('This invite has already been used the maximum number of times.');
    }

    await tx.roomMember.create({
      data: {
        id: newMemberId(),
        roomId: invite.roomId,
        userId,
        role: RoomRole.MEMBER,
      },
    });
  });

  logger.info({ roomId: invite.roomId, userId, inviteId: invite.id }, 'invite redeemed');

  return {
    roomId: invite.roomId,
    roomName: invite.room.name,
    inviteId: invite.id,
    alreadyMember: false,
  };
}
