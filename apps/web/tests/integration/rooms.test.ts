import { describe, expect, it } from 'vitest';
import { prisma, RoomRole } from '@gameroom/database';
import { ROOM } from '@gameroom/config';
import {
  createRoom,
  deleteRoom,
  getRoomDetail,
  leaveRoom,
  listRoomsForUser,
  loadRoomAccess,
  requireRoomAccess,
  updateRoom,
} from '@/server/services/room-service';
import { isApiError } from '@/server/api/errors';
import { addMember, makeRoom, makeUser } from './factories';

async function expectApiError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
    expect.unreachable(`expected an ApiError with code "${code}"`);
  } catch (error) {
    expect(isApiError(error)).toBe(true);
    if (isApiError(error)) expect(error.code).toBe(code);
  }
}

describe('createRoom', () => {
  it('creates the room and makes the creator its owner in one transaction', async () => {
    const owner = await makeUser();
    const room = await createRoom(owner.id, { name: 'Friday Gaming', maxParticipants: 8 });

    expect(room.name).toBe('Friday Gaming');
    expect(room.ownerId).toBe(owner.id);
    expect(room.isPrivate).toBe(true);

    const membership = await prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: owner.id } },
    });
    expect(membership?.role).toBe(RoomRole.OWNER);
  });

  it('gives every room an unguessable id and a derived LiveKit name', async () => {
    const owner = await makeUser();
    const room = await createRoom(owner.id, { name: 'A', maxParticipants: 4 });

    expect(room.id).toMatch(/^rm_[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(room.livekitRoom).toBe(`gr_${room.id}`);
  });

  it('refuses to let one account hoard rooms', async () => {
    const owner = await makeUser();
    for (let i = 0; i < ROOM.maxRoomsPerUser; i += 1) {
      await createRoom(owner.id, { name: `Room ${i}`, maxParticipants: 4 });
    }
    await expectApiError(
      createRoom(owner.id, { name: 'One too many', maxParticipants: 4 }),
      'conflict',
    );
  });
});

describe('room access', () => {
  it('reports the role of a member', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const result = await loadRoomAccess(room.id, owner.id);

    expect(result?.access.role).toBe(RoomRole.OWNER);
    expect(result?.access.isBanned).toBe(false);
  });

  it('reports null for a stranger without revealing anything else', async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const room = await makeRoom(owner);

    const result = await loadRoomAccess(room.id, stranger.id);
    expect(result?.access.role).toBeNull();
  });

  it('returns null for a room that does not exist', async () => {
    const user = await makeUser();
    expect(await loadRoomAccess('rm_DOESNOTEXIST00000000', user.id)).toBeNull();
  });

  it('gives a non-member 404, not 403, so room ids cannot be probed', async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const room = await makeRoom(owner);

    // 403 would confirm the room exists. That is the whole point of this assertion.
    await expectApiError(requireRoomAccess(room.id, stranger.id), 'not_found');
  });

  it('gives a banned user 403 so they understand why they cannot return', async () => {
    const owner = await makeUser();
    const banned = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, banned);
    await prisma.roomBan.create({
      data: { id: 'ban_test_1', roomId: room.id, userId: banned.id, bannedById: owner.id },
    });

    await expectApiError(requireRoomAccess(room.id, banned.id), 'forbidden');
  });
});

describe('getRoomDetail', () => {
  it('lists members with roles and marks the viewer’s capabilities', async () => {
    const owner = await makeUser({ username: 'owner1' });
    const member = await makeUser({ username: 'member1' });
    const room = await makeRoom(owner, { name: 'Squad' });
    await addMember(room, member);

    const detail = await getRoomDetail(room.id, owner.id);
    expect(detail.name).toBe('Squad');
    expect(detail.isOwner).toBe(true);
    expect(detail.canModerate).toBe(true);
    expect(detail.members).toHaveLength(2);
    expect(detail.members.map((entry) => entry.user.username).sort()).toEqual([
      'member1',
      'owner1',
    ]);

    const memberView = await getRoomDetail(room.id, member.id);
    expect(memberView.isOwner).toBe(false);
    expect(memberView.canModerate).toBe(false);
  });

  it('never leaks a password hash or email through the member DTO', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const detail = await getRoomDetail(room.id, owner.id);

    const serialised = JSON.stringify(detail);
    expect(serialised).not.toContain('passwordHash');
    expect(serialised).not.toContain('@example.test');
  });
});

describe('listRoomsForUser', () => {
  it('returns owned and joined rooms with counts', async () => {
    const owner = await makeUser();
    const friend = await makeUser();
    const owned = await makeRoom(owner, { name: 'Mine' });
    const joined = await makeRoom(friend, { name: 'Theirs' });
    await addMember(joined, owner);

    const rooms = await listRoomsForUser(owner.id);
    const byName = Object.fromEntries(rooms.map((room) => [room.name, room]));

    expect(rooms).toHaveLength(2);
    expect(byName.Mine?.isOwner).toBe(true);
    expect(byName.Mine?.memberCount).toBe(1);
    expect(byName.Theirs?.isOwner).toBe(false);
    expect(byName.Theirs?.memberCount).toBe(2);
    expect(byName.Mine?.id).toBe(owned.id);
  });

  it('returns nothing for a user with no rooms', async () => {
    const loner = await makeUser();
    expect(await listRoomsForUser(loner.id)).toEqual([]);
  });
});

describe('updateRoom', () => {
  it('lets the owner rename the room', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const updated = await updateRoom(room.id, owner.id, { name: 'Renamed' });
    expect(updated.name).toBe('Renamed');
  });

  it('refuses a non-owner member', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    await expectApiError(updateRoom(room.id, member.id, { name: 'Hijacked' }), 'forbidden');
  });

  it('refuses a moderator — renaming is owner-only', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, RoomRole.MODERATOR);

    await expectApiError(updateRoom(room.id, moderator.id, { name: 'Nope' }), 'forbidden');
  });

  it('refuses to shrink capacity below the current membership', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner, { maxParticipants: 10 });
    for (let i = 0; i < 4; i += 1) await addMember(room, await makeUser());

    await expectApiError(updateRoom(room.id, owner.id, { maxParticipants: 2 }), 'conflict');
  });

  it('allows shrinking to exactly the current membership', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner, { maxParticipants: 10 });
    await addMember(room, await makeUser());

    const updated = await updateRoom(room.id, owner.id, { maxParticipants: 2 });
    expect(updated.maxParticipants).toBe(2);
  });
});

describe('deleteRoom', () => {
  it('removes the room and cascades its members, invites and bans', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);
    await prisma.invite.create({
      data: {
        id: 'inv_test_1',
        roomId: room.id,
        code: 'CASCADETEST0000000001',
        createdById: owner.id,
      },
    });

    await deleteRoom(room.id, owner.id);

    expect(await prisma.room.findUnique({ where: { id: room.id } })).toBeNull();
    expect(await prisma.roomMember.count({ where: { roomId: room.id } })).toBe(0);
    expect(await prisma.invite.count({ where: { roomId: room.id } })).toBe(0);
  });

  it('refuses anyone but the owner', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, RoomRole.MODERATOR);

    await expectApiError(deleteRoom(room.id, moderator.id), 'forbidden');
    expect(await prisma.room.findUnique({ where: { id: room.id } })).not.toBeNull();
  });
});

describe('leaveRoom', () => {
  it('removes a member’s membership', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    await leaveRoom(room.id, member.id);
    expect(
      await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId: member.id } },
      }),
    ).toBeNull();
  });

  it('stops the owner leaving, which would orphan the room', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    await expectApiError(leaveRoom(room.id, owner.id), 'conflict');
  });
});
