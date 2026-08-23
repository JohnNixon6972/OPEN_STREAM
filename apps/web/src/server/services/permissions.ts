import 'server-only';
import { RoomRole } from '@gameroom/database';

/**
 * Room authorisation.
 *
 * Deliberately pure functions over a plain descriptor rather than methods on a Prisma
 * model: authorisation is the part of the system most worth unit-testing exhaustively,
 * and pure functions make that trivial. Every route derives a RoomAccess from the
 * database and then asks these questions — no route ever inspects roles inline.
 */

export interface RoomAccess {
  readonly role: RoomRole | null;
  readonly isBanned: boolean;
  readonly ownerId: string;
  readonly userId: string;
}

export function isMember(access: RoomAccess): boolean {
  return access.role !== null && !access.isBanned;
}

export function isOwner(access: RoomAccess): boolean {
  return access.ownerId === access.userId && access.role === RoomRole.OWNER;
}

export function canModerate(access: RoomAccess): boolean {
  if (access.isBanned) return false;
  return access.role === RoomRole.OWNER || access.role === RoomRole.MODERATOR;
}

/** Rename, change capacity, manage invites, delete. Owner only. */
export function canManageRoom(access: RoomAccess): boolean {
  return isOwner(access);
}

/** Publish audio/video into the room. Any non-banned member. */
export function canPublishMedia(access: RoomAccess): boolean {
  return isMember(access);
}

/**
 * Whether `actor` may remove `target`.
 *
 * The owner can remove anyone but themselves — an owner leaving must delete or transfer
 * the room, otherwise a room could end up with no one able to manage it. Moderators can
 * only remove plain members, so a moderator cannot depose a peer or the owner.
 */
export function canRemoveMember(
  actor: RoomAccess,
  targetRole: RoomRole,
  targetUserId: string,
): boolean {
  if (actor.userId === targetUserId) return false;
  if (targetRole === RoomRole.OWNER) return false;
  if (isOwner(actor)) return true;
  if (canModerate(actor)) return targetRole === RoomRole.MEMBER;
  return false;
}

/** Owners cannot simply leave; they must delete the room or hand it over. */
export function canLeaveRoom(access: RoomAccess): boolean {
  return isMember(access) && !isOwner(access);
}
