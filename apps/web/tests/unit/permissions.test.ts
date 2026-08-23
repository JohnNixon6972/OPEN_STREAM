import { describe, expect, it } from 'vitest';
import { RoomRole } from '@gameroom/database';
import {
  canLeaveRoom,
  canManageRoom,
  canModerate,
  canPublishMedia,
  canRemoveMember,
  isMember,
  isOwner,
  type RoomAccess,
} from '@/server/services/permissions';

/**
 * Authorisation is the highest-consequence pure logic in the app, so it is tested
 * exhaustively rather than by example.
 */

const OWNER_ID = 'usr_owner';

function access(overrides: Partial<RoomAccess> = {}): RoomAccess {
  return {
    role: RoomRole.MEMBER,
    isBanned: false,
    ownerId: OWNER_ID,
    userId: 'usr_member',
    ...overrides,
  };
}

const owner = access({ role: RoomRole.OWNER, userId: OWNER_ID });
const moderator = access({ role: RoomRole.MODERATOR, userId: 'usr_mod' });
const member = access();
const stranger = access({ role: null, userId: 'usr_stranger' });
const banned = access({ isBanned: true });

describe('isMember', () => {
  it('is true for anyone with a role', () => {
    expect(isMember(owner)).toBe(true);
    expect(isMember(moderator)).toBe(true);
    expect(isMember(member)).toBe(true);
  });

  it('is false for a stranger', () => {
    expect(isMember(stranger)).toBe(false);
  });

  it('is false for a banned user even though they still hold a role', () => {
    expect(isMember(banned)).toBe(false);
  });
});

describe('isOwner', () => {
  it('requires BOTH the OWNER role and a matching ownerId', () => {
    expect(isOwner(owner)).toBe(true);
    // A stale OWNER role row on a transferred room must not grant ownership.
    expect(isOwner(access({ role: RoomRole.OWNER, userId: 'usr_impostor' }))).toBe(false);
    // Nor does being the ownerId without the role.
    expect(isOwner(access({ role: RoomRole.MEMBER, userId: OWNER_ID }))).toBe(false);
  });
});

describe('canManageRoom', () => {
  it('is owner-only', () => {
    expect(canManageRoom(owner)).toBe(true);
    expect(canManageRoom(moderator)).toBe(false);
    expect(canManageRoom(member)).toBe(false);
    expect(canManageRoom(stranger)).toBe(false);
  });
});

describe('canModerate', () => {
  it('includes owners and moderators', () => {
    expect(canModerate(owner)).toBe(true);
    expect(canModerate(moderator)).toBe(true);
  });

  it('excludes plain members and strangers', () => {
    expect(canModerate(member)).toBe(false);
    expect(canModerate(stranger)).toBe(false);
  });

  it('excludes a banned moderator', () => {
    expect(canModerate(access({ role: RoomRole.MODERATOR, isBanned: true }))).toBe(false);
  });
});

describe('canPublishMedia', () => {
  it('lets any non-banned member publish', () => {
    expect(canPublishMedia(member)).toBe(true);
    expect(canPublishMedia(owner)).toBe(true);
  });

  it('refuses strangers and banned users', () => {
    expect(canPublishMedia(stranger)).toBe(false);
    expect(canPublishMedia(banned)).toBe(false);
  });
});

describe('canRemoveMember', () => {
  it('lets the owner remove moderators and members', () => {
    expect(canRemoveMember(owner, RoomRole.MODERATOR, 'usr_mod')).toBe(true);
    expect(canRemoveMember(owner, RoomRole.MEMBER, 'usr_member')).toBe(true);
  });

  it('lets a moderator remove only plain members', () => {
    expect(canRemoveMember(moderator, RoomRole.MEMBER, 'usr_member')).toBe(true);
    // A moderator cannot depose a peer — that is how a room gets taken over.
    expect(canRemoveMember(moderator, RoomRole.MODERATOR, 'usr_mod2')).toBe(false);
    expect(canRemoveMember(moderator, RoomRole.OWNER, OWNER_ID)).toBe(false);
  });

  it('never lets a plain member remove anyone', () => {
    expect(canRemoveMember(member, RoomRole.MEMBER, 'usr_other')).toBe(false);
    expect(canRemoveMember(member, RoomRole.MODERATOR, 'usr_mod')).toBe(false);
  });

  it('never allows removing the owner, not even by the owner', () => {
    expect(canRemoveMember(owner, RoomRole.OWNER, OWNER_ID)).toBe(false);
  });

  it('never allows removing yourself — that is what leaving is for', () => {
    expect(canRemoveMember(moderator, RoomRole.MODERATOR, 'usr_mod')).toBe(false);
    expect(canRemoveMember(member, RoomRole.MEMBER, 'usr_member')).toBe(false);
  });

  it('refuses a banned actor', () => {
    const bannedMod = access({ role: RoomRole.MODERATOR, userId: 'usr_mod', isBanned: true });
    expect(canRemoveMember(bannedMod, RoomRole.MEMBER, 'usr_member')).toBe(false);
  });
});

describe('canLeaveRoom', () => {
  it('lets members and moderators leave', () => {
    expect(canLeaveRoom(member)).toBe(true);
    expect(canLeaveRoom(moderator)).toBe(true);
  });

  it('stops the owner leaving, which would orphan the room', () => {
    expect(canLeaveRoom(owner)).toBe(false);
  });

  it('is meaningless for a stranger', () => {
    expect(canLeaveRoom(stranger)).toBe(false);
  });
});
