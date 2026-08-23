import { describe, expect, it } from 'vitest';
import { prisma, newInviteId, randomToken } from '@gameroom/database';
import { INVITE } from '@gameroom/config';
import {
  createInvite,
  listInvites,
  previewInvite,
  redeemInvite,
  revokeInvite,
} from '@/server/services/invite-service';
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

/** Insert an invite directly so its state (expiry, uses) can be controlled precisely. */
async function seedInvite(
  roomId: string,
  createdById: string,
  overrides: {
    expiresAt?: Date | null;
    maxUses?: number | null;
    useCount?: number;
    revokedAt?: Date | null;
  } = {},
) {
  return prisma.invite.create({
    data: {
      id: newInviteId(),
      roomId,
      code: randomToken(INVITE.codeLength),
      createdById,
      expiresAt: overrides.expiresAt ?? null,
      maxUses: overrides.maxUses ?? null,
      useCount: overrides.useCount ?? 0,
      revokedAt: overrides.revokedAt ?? null,
    },
  });
}

describe('createInvite', () => {
  it('produces a high-entropy code and a full URL', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);

    const invite = await createInvite(room.id, owner.id, { expiresInHours: 24, maxUses: 5 });

    expect(invite.code).toHaveLength(INVITE.codeLength);
    expect(invite.code).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/);
    expect(invite.url).toContain(`/invite/${invite.code}`);
    expect(invite.isActive).toBe(true);
    expect(invite.useCount).toBe(0);
  });

  it('generates a different code every time', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const codes = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      const invite = await createInvite(room.id, owner.id, { expiresInHours: 24, maxUses: 1 });
      codes.add(invite.code);
    }
    expect(codes.size).toBe(5);
  });

  it('honours a never-expiring, unlimited-use link', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await createInvite(room.id, owner.id, { expiresInHours: null, maxUses: null });
    expect(invite.expiresAt).toBeNull();
    expect(invite.maxUses).toBeNull();
  });

  it('refuses a non-owner, even a moderator', async () => {
    const owner = await makeUser();
    const moderator = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, moderator, 'MODERATOR');

    await expectApiError(
      createInvite(room.id, moderator.id, { expiresInHours: 24, maxUses: 1 }),
      'forbidden',
    );
  });

  it('refuses a stranger with 404 rather than confirming the room exists', async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const room = await makeRoom(owner);

    await expectApiError(
      createInvite(room.id, stranger.id, { expiresInHours: 24, maxUses: 1 }),
      'not_found',
    );
  });

  it('caps the number of LIVE invites per room', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);

    for (let i = 0; i < INVITE.maxActivePerRoom; i += 1) {
      await createInvite(room.id, owner.id, { expiresInHours: 24, maxUses: 1 });
    }
    await expectApiError(
      createInvite(room.id, owner.id, { expiresInHours: 24, maxUses: 1 }),
      'conflict',
    );
  });

  it('does not count revoked or expired invites against the cap', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);

    for (let i = 0; i < INVITE.maxActivePerRoom; i += 1) {
      await seedInvite(room.id, owner.id, { revokedAt: new Date() });
    }
    for (let i = 0; i < INVITE.maxActivePerRoom; i += 1) {
      await seedInvite(room.id, owner.id, { expiresAt: new Date(Date.now() - 1_000) });
    }

    // Dead links are not a security risk, so they must not block making a working one.
    const invite = await createInvite(room.id, owner.id, { expiresInHours: 24, maxUses: 1 });
    expect(invite.isActive).toBe(true);
  });
});

describe('previewInvite', () => {
  it('shows the room name and counts for a valid code', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner, { name: 'GTA Squad' });
    const invite = await seedInvite(room.id, owner.id);

    const preview = await previewInvite(invite.code, null);
    expect(preview.valid).toBe(true);
    expect(preview.roomName).toBe('GTA Squad');
    expect(preview.memberCount).toBe(1);
  });

  it('never exposes the room id or the member list', async () => {
    const owner = await makeUser({ username: 'secretowner' });
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id);

    const serialised = JSON.stringify(await previewInvite(invite.code, null));
    expect(serialised).not.toContain(room.id);
    expect(serialised).not.toContain('secretowner');
  });

  it('explains an unknown code without throwing', async () => {
    const preview = await previewInvite('NOSUCHCODE0000000000AA', null);
    expect(preview.valid).toBe(false);
    expect(preview.reason).toBeTruthy();
  });

  it('explains a revoked code', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, { revokedAt: new Date() });

    const preview = await previewInvite(invite.code, null);
    expect(preview.valid).toBe(false);
    expect(preview.reason).toMatch(/revoked/i);
  });

  it('explains an expired code', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, {
      expiresAt: new Date(Date.now() - 60_000),
    });

    const preview = await previewInvite(invite.code, null);
    expect(preview.valid).toBe(false);
    expect(preview.reason).toMatch(/expired/i);
  });

  it('explains an exhausted code', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, { maxUses: 2, useCount: 2 });

    const preview = await previewInvite(invite.code, null);
    expect(preview.valid).toBe(false);
    expect(preview.reason).toMatch(/maximum number of times/i);
  });

  it('tells an existing member they can just walk in', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);
    const invite = await seedInvite(room.id, owner.id);

    const preview = await previewInvite(invite.code, member.id);
    expect(preview.valid).toBe(true);
    expect(preview.alreadyMember).toBe(true);
  });

  it('refuses a banned viewer', async () => {
    const owner = await makeUser();
    const banned = await makeUser();
    const room = await makeRoom(owner);
    await prisma.roomBan.create({
      data: { id: 'ban_prev_1', roomId: room.id, userId: banned.id, bannedById: owner.id },
    });
    const invite = await seedInvite(room.id, owner.id);

    const preview = await previewInvite(invite.code, banned.id);
    expect(preview.valid).toBe(false);
  });

  it('accepts a mistyped code that Crockford base32 can repair', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await prisma.invite.create({
      data: {
        id: newInviteId(),
        roomId: room.id,
        code: '0123456789ABCDEFGHJKMN',
        createdById: owner.id,
      },
    });

    // Someone read it aloud: "oh" for zero, "ell"/"eye" for one.
    const preview = await previewInvite('o123456789abcdefghjkmn', null);
    expect(preview.valid).toBe(true);
    expect(invite.code).toBe('0123456789ABCDEFGHJKMN');
  });
});

describe('redeemInvite', () => {
  it('adds the redeemer as a member and burns one use', async () => {
    const owner = await makeUser();
    const joiner = await makeUser();
    const room = await makeRoom(owner, { name: 'Squad' });
    const invite = await seedInvite(room.id, owner.id, { maxUses: 5 });

    const result = await redeemInvite(invite.code, joiner.id);
    expect(result.roomId).toBe(room.id);
    expect(result.roomName).toBe('Squad');
    expect(result.alreadyMember).toBe(false);

    const membership = await prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: joiner.id } },
    });
    expect(membership?.role).toBe('MEMBER');

    const after = await prisma.invite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(after.useCount).toBe(1);
  });

  it('is a no-op for an existing member and does NOT burn a use', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, { maxUses: 1 });

    const result = await redeemInvite(invite.code, owner.id);
    expect(result.alreadyMember).toBe(true);

    const after = await prisma.invite.findUniqueOrThrow({ where: { id: invite.id } });
    // Otherwise re-clicking your own link would consume the only use.
    expect(after.useCount).toBe(0);
  });

  it('rejects a revoked invite', async () => {
    const owner = await makeUser();
    const joiner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, { revokedAt: new Date() });

    await expectApiError(redeemInvite(invite.code, joiner.id), 'forbidden');
  });

  it('rejects an expired invite', async () => {
    const owner = await makeUser();
    const joiner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, {
      expiresAt: new Date(Date.now() - 1_000),
    });

    await expectApiError(redeemInvite(invite.code, joiner.id), 'forbidden');
  });

  it('rejects an exhausted invite', async () => {
    const owner = await makeUser();
    const joiner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id, { maxUses: 1, useCount: 1 });

    await expectApiError(redeemInvite(invite.code, joiner.id), 'forbidden');
  });

  it('rejects a banned user even with a perfectly valid invite', async () => {
    const owner = await makeUser();
    const banned = await makeUser();
    const room = await makeRoom(owner);
    await prisma.roomBan.create({
      data: { id: 'ban_redeem_1', roomId: room.id, userId: banned.id, bannedById: owner.id },
    });
    const invite = await seedInvite(room.id, owner.id);

    await expectApiError(redeemInvite(invite.code, banned.id), 'forbidden');
  });

  it('rejects an unknown code', async () => {
    const joiner = await makeUser();
    await expectApiError(redeemInvite('NOSUCHCODE0000000000AA', joiner.id), 'not_found');
  });

  it('refuses to overfill a room', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner, { maxParticipants: 2 });
    await addMember(room, await makeUser());
    const invite = await seedInvite(room.id, owner.id);

    const latecomer = await makeUser();
    await expectApiError(redeemInvite(invite.code, latecomer.id), 'conflict');
  });

  it('lets exactly maxUses people in, never more, under concurrency', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner, { maxParticipants: 20 });
    const invite = await seedInvite(room.id, owner.id, { maxUses: 3 });

    const joiners = await Promise.all(Array.from({ length: 8 }, () => makeUser()));

    // All eight redeem simultaneously. The conditional UPDATE in the service is what
    // makes this safe — a read-then-write would let several past the check together.
    const results = await Promise.allSettled(
      joiners.map((joiner) => redeemInvite(invite.code, joiner.id)),
    );

    const succeeded = results.filter((result) => result.status === 'fulfilled').length;
    expect(succeeded).toBe(3);

    const after = await prisma.invite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(after.useCount).toBe(3);
    // Owner + exactly three redeemers.
    expect(await prisma.roomMember.count({ where: { roomId: room.id } })).toBe(4);
  });
});

describe('listInvites / revokeInvite', () => {
  it('lists invites for the owner only', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const room = await makeRoom(owner);
    await addMember(room, member);
    await seedInvite(room.id, owner.id);

    expect(await listInvites(room.id, owner.id)).toHaveLength(1);
    await expectApiError(listInvites(room.id, member.id), 'forbidden');
  });

  it('revokes an invite so it stops working immediately', async () => {
    const owner = await makeUser();
    const joiner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id);

    await revokeInvite(room.id, invite.id, owner.id);

    const preview = await previewInvite(invite.code, null);
    expect(preview.valid).toBe(false);
    await expectApiError(redeemInvite(invite.code, joiner.id), 'forbidden');
  });

  it('refuses to revoke an invite belonging to another room', async () => {
    const owner = await makeUser();
    const roomA = await makeRoom(owner);
    const roomB = await makeRoom(owner);
    const invite = await seedInvite(roomA.id, owner.id);

    // The roomId in the path must match the invite; otherwise a room owner could revoke
    // links belonging to rooms they do not own.
    await expectApiError(revokeInvite(roomB.id, invite.id, owner.id), 'not_found');
  });

  it('is idempotent-safe: revoking twice reports not found the second time', async () => {
    const owner = await makeUser();
    const room = await makeRoom(owner);
    const invite = await seedInvite(room.id, owner.id);

    await revokeInvite(room.id, invite.id, owner.id);
    await expectApiError(revokeInvite(room.id, invite.id, owner.id), 'not_found');
  });
});
