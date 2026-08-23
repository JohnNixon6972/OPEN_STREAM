import 'server-only';
import { prisma, newUserId, Prisma, type User } from '@gameroom/database';
import type { RegisterInput } from '@/lib/schemas';
import type { AccountDto } from '@/types/api';
import { ApiError } from '../api/errors';
import { log } from '../logger';
import { DUMMY_PASSWORD_HASH, hashPassword, needsRehash, verifyPassword } from '../auth/password';

const logger = log('users');

export function toAccountDto(user: User): AccountDto {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function registerUser(input: RegisterInput): Promise<User> {
  const usernameLower = input.username.toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    const user = await prisma.user.create({
      data: {
        id: newUserId(),
        username: input.username,
        usernameLower,
        email: input.email,
        passwordHash,
      },
    });
    logger.info({ userId: user.id }, 'user registered');
    return user;
  } catch (error) {
    // Rely on the unique constraints rather than a pre-flight SELECT: a check-then-insert
    // has a race window where two simultaneous signups both see "available".
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const target = error.meta?.target;
      const fields = Array.isArray(target) ? target.map(String) : [String(target ?? '')];
      if (fields.some((field) => field.includes('email'))) {
        throw new ApiError('conflict', 'That email is already registered.', {
          fields: { email: ['That email is already registered.'] },
        });
      }
      throw new ApiError('conflict', 'That username is taken.', {
        fields: { username: ['That username is taken.'] },
      });
    }
    throw error;
  }
}

/**
 * Verify credentials.
 *
 * Returns null for both "no such account" and "wrong password" — distinguishing them
 * would turn the login form into an account-existence oracle. The dummy-hash comparison
 * keeps the timing of the two cases indistinguishable too, which matters because a
 * missing bcrypt call is ~100ms faster and trivially measurable.
 */
export async function authenticate(email: string, password: string): Promise<User | null> {
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return null;
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;

  // Transparent upgrade: if the stored hash predates a cost increase, re-hash now that we
  // legitimately hold the plaintext.
  if (needsRehash(user.passwordHash)) {
    const upgraded = await hashPassword(password);
    await prisma.user
      .update({ where: { id: user.id }, data: { passwordHash: upgraded } })
      .catch((error: unknown) => {
        logger.warn(
          { err: error instanceof Error ? error.message : String(error), userId: user.id },
          'password rehash failed',
        );
      });
  }

  return user;
}

export async function findUserById(userId: string): Promise<User | null> {
  return prisma.user.findUnique({ where: { id: userId } });
}
