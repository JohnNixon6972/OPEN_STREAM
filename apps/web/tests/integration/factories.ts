import { prisma, newUserId, RoomRole } from '@gameroom/database';
import { hashPassword } from '@/server/auth/password';
import { createRoom } from '@/server/services/room-service';
import type { User, Room } from '@gameroom/database';

/** Test fixtures. Deliberately go through the real services where one exists, so the
 *  fixtures exercise the same invariants production does. */

let counter = 0;

export async function makeUser(
  overrides: { username?: string; password?: string } = {},
): Promise<User> {
  counter += 1;
  const username = overrides.username ?? `tester${counter}`;
  return prisma.user.create({
    data: {
      id: newUserId(),
      username,
      usernameLower: username.toLowerCase(),
      email: `${username.toLowerCase()}@example.test`,
      passwordHash: await hashPassword(overrides.password ?? 'a-good-passphrase'),
    },
  });
}

export async function makeRoom(
  owner: User,
  overrides: { name?: string; maxParticipants?: number } = {},
): Promise<Room> {
  counter += 1;
  return createRoom(owner.id, {
    name: overrides.name ?? `Room ${counter}`,
    maxParticipants: overrides.maxParticipants ?? 10,
  });
}

/** Add a user to a room directly, bypassing the invite flow. */
export async function addMember(
  room: Room,
  user: User,
  role: RoomRole = RoomRole.MEMBER,
): Promise<void> {
  counter += 1;
  await prisma.roomMember.create({
    data: { id: `mem_test_${counter}`, roomId: room.id, userId: user.id, role },
  });
}
