import { describe, expect, it } from 'vitest';
import { prisma, RoomRole } from '@gameroom/database';
import { listBans, removeMember, unbanUser } from '@/server/services/member-service';
import { redeemInvite, createInvite } from '@/server/services/invite-service';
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

describe('removeMember', () => {
  it('lets the owner kick a member', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    const result = await removeMember(room.id, owner.id, member.id, { ban: false });
    expect(result.banned).toBe(false);

    expect(
      await prisma.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId: member.id } },
      }),
    ).toBeNull();
  });

  it('leaves no ban record on a plain kick, so they can be re-invited', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    await removeMember(room.id, owner.id, member.id, { ban: false });
    expect(await prisma.roomBan.count({ where: { roomId: room.id } })).toBe(0);

    const invite = await createInvite(room.id, owner.id, { expiresInHours: 1, maxUses: 1 });
    await expect(redeemInvite(invite.code, member.id)).resolves.toMatchObject({
      roomId: room.id,
    });
  });

  it('records a ban that survives a valid invite', async () => {
    const owner = await makeUser();
    const troll = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, troll);

    const result = await removeMember(room.id, owner.id, troll.id, {
      ban: true,
      reason: 'Kept screaming',
    });
    expect(result.banned).toBe(true);

    const ban = await prisma.roomBan.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: troll.id } },
    });
    expect(ban?.reason).toBe('Kept screaming');

    const invite = await createInvite(room.id, owner.id, { expiresInHours: 1, maxUses: 1 });
    await expectApiError(redeemInvite(invite.code, troll.id), 'forbidden');
  });

  it('lets a moderator remove a plain member', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, RoomRole.MODERATOR);
    await addMember(room, member);

    await expect(
      removeMember(room.id, moderator.id, member.id, { ban: false }),
    ).resolves.toBeTruthy();
  });

  it('stops a moderator removing another moderator', async () => {
    const owner = await makeUser();
    const modA = await makeUser();
    const modB = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, modA, RoomRole.MODERATOR);
    await addMember(room, modB, RoomRole.MODERATOR);

    await expectApiError(removeMember(room.id, modA.id, modB.id, { ban: false }), 'forbidden');
  });

  it('stops anyone removing the owner', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, RoomRole.MODERATOR);

    await expectApiError(
      removeMember(room.id, moderator.id, owner.id, { ban: false }),
      'forbidden',
    );
  });

  it('stops a plain member removing anyone', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const other = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);
    await addMember(room, other);

    await expectApiError(removeMember(room.id, member.id, other.id, { ban: false }), 'forbidden');
  });

  it('directs a self-removal to "leave room" instead', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, RoomRole.MODERATOR);

    await expectApiError(
      removeMember(room.id, moderator.id, moderator.id, { ban: false }),
      'bad_request',
    );
  });

  it('reports not found for someone who is not in the room', async () => {
    const owner = await makeUser();
    const outsider = await makeUser();
    const room = await makeRoom(owner);

    await expectApiError(removeMember(room.id, owner.id, outsider.id, { ban: false }), 'not_found');
  });

  it('hides the room entirely from a stranger attempting moderation', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const stranger = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    await expectApiError(
      removeMember(room.id, stranger.id, member.id, { ban: false }),
      'not_found',
    );
  });
});

describe('bans', () => {
  it('lists bans for a moderator', async () => {
    const owner = await makeUser({ username: 'owner9' });
    const troll = await makeUser({ username: 'troll9' });
    const room = await makeRoom(owner);
    await addMember(room, troll);
    await removeMember(room.id, owner.id, troll.id, { ban: true, reason: 'Spam' });

    const bans = await listBans(room.id, owner.id);
    expect(bans).toHaveLength(1);
    expect(bans[0]?.user.username).toBe('troll9');
    expect(bans[0]?.reason).toBe('Spam');
  });

  it('refuses to list bans for a plain member', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);

    await expectApiError(listBans(room.id, member.id), 'forbidden');
  });

  it('lifts a ban so an invite works again', async () => {
    const owner = await makeUser();
    const forgiven = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, forgiven);
    await removeMember(room.id, owner.id, forgiven.id, { ban: true });

    await unbanUser(room.id, owner.id, forgiven.id);

    const invite = await createInvite(room.id, owner.id, { expiresInHours: 1, maxUses: 1 });
    await expect(redeemInvite(invite.code, forgiven.id)).resolves.toMatchObject({
      roomId: room.id,
    });
  });

  it('reports not found when lifting a ban that does not exist', async () => {
    const owner = await makeUser();
    const nobody = await makeUser();
    const room = await makeRoom(owner);

    await expectApiError(unbanUser(room.id, owner.id, nobody.id), 'not_found');
  });
});
