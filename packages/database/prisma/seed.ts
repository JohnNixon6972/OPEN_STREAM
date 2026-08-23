/**
 * Development seed.
 *
 *   npm run db:seed
 *
 * Creates two accounts and a room they share, so you can test a two-participant call
 * without registering twice. Idempotent: safe to re-run.
 *
 * Refuses to run against a production database. Seeded accounts have a known password,
 * which would be a real vulnerability if it ever escaped a developer machine.
 */

import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient, RoomRole } from '@prisma/client';
import { newInviteId, newMemberId, newRoomId, newUserId, randomToken } from '../src/ids';

const prisma = new PrismaClient();

const SEED_PASSWORD = 'gameroom-dev-password';

/** Mirrors apps/web/src/server/auth/password.ts — SHA-256 pre-hash, then bcrypt. */
async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(createHash('sha256').update(password, 'utf8').digest('base64'), 12);
}

async function upsertUser(username: string): Promise<string> {
  const email = `${username}@example.test`;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing.id;

  const user = await prisma.user.create({
    data: {
      id: newUserId(),
      username,
      usernameLower: username.toLowerCase(),
      email,
      passwordHash: await hashPassword(SEED_PASSWORD),
    },
  });
  return user.id;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database — the seed password is public.');
  }

  const aliceId = await upsertUser('alice');
  const bobId = await upsertUser('bob');

  const existingRoom = await prisma.room.findFirst({
    where: { ownerId: aliceId, name: 'Friday Gaming' },
  });

  const roomId = existingRoom?.id ?? newRoomId();

  if (!existingRoom) {
    await prisma.$transaction(async (tx) => {
      await tx.room.create({
        data: {
          id: roomId,
          name: 'Friday Gaming',
          ownerId: aliceId,
          maxParticipants: 10,
          isPrivate: true,
          livekitRoom: `gr_${roomId}`,
        },
      });
      await tx.roomMember.create({
        data: { id: newMemberId(), roomId, userId: aliceId, role: RoomRole.OWNER },
      });
      await tx.roomMember.create({
        data: { id: newMemberId(), roomId, userId: bobId, role: RoomRole.MEMBER },
      });
    });
  }

  const inviteCode = randomToken(22);
  await prisma.invite.create({
    data: {
      id: newInviteId(),
      roomId,
      code: inviteCode,
      createdById: aliceId,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      maxUses: 25,
    },
  });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  console.log(`
Seeded.

  alice@example.test  /  ${SEED_PASSWORD}
  bob@example.test    /  ${SEED_PASSWORD}

  Room:   Friday Gaming
  Direct: ${appUrl}/room/${roomId}
  Invite: ${appUrl}/invite/${inviteCode}

Open the two accounts in separate browser profiles to test a real call.
`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
