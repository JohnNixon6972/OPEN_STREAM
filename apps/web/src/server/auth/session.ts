import 'server-only';
import { createHash } from 'node:crypto';
import { SESSION } from '@gameroom/config';
import { prisma, newSessionId, randomToken, type User } from '@gameroom/database';
import { getEnv } from '../env';
import { log } from '../logger';

/**
 * Server-side sessions.
 *
 * The cookie carries a high-entropy opaque token; the database stores only its SHA-256
 * digest. A leaked database backup therefore cannot be replayed as a login, which is the
 * whole reason for not storing the token directly. SHA-256 (not bcrypt) is correct here:
 * the token has 160 bits of real entropy, so there is no dictionary to defend against and
 * we want validation to cost microseconds on every request.
 *
 * Sessions are stateful rather than a stateless JWT on purpose — revocation must be
 * immediate. "Sign out everywhere" and "kick a compromised session" are impossible to do
 * honestly with a self-contained token.
 */

const logger = log('session');

export interface SessionUser {
  id: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  createdAt: Date;
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt,
  };
}

export async function createSession(
  userId: string,
  context: { userAgent?: string | null; ipHash?: string | null } = {},
): Promise<CreatedSession> {
  const env = getEnv();
  const token = randomToken(SESSION.tokenEntropyBytes * 2);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1_000);

  await prisma.session.create({
    data: {
      id: newSessionId(),
      userId,
      tokenHash: hashToken(token),
      userAgent: context.userAgent ?? null,
      ipHash: context.ipHash ?? null,
      expiresAt,
    },
  });

  return { token, expiresAt };
}

/**
 * Resolve a raw cookie token to a user, or null.
 *
 * `lastUsedAt` is refreshed at most once an hour (SESSION.touchIntervalMs) so an active
 * user does not generate a database write on every single request.
 */
export async function validateSession(
  token: string | undefined | null,
): Promise<SessionUser | null> {
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });

  if (!session) return null;
  if (session.revokedAt !== null) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;

  if (Date.now() - session.lastUsedAt.getTime() > SESSION.touchIntervalMs) {
    // Fire-and-forget: a failed touch must not fail the request.
    prisma.session
      .update({ where: { id: session.id }, data: { lastUsedAt: new Date() } })
      .catch((error: unknown) => {
        logger.warn(
          { err: error instanceof Error ? error.message : String(error) },
          'failed to touch session',
        );
      });
  }

  return toSessionUser(session.user);
}

export async function revokeSession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Revoke every live session for a user (password change, "sign out everywhere"). */
export async function revokeAllSessions(userId: string): Promise<number> {
  const result = await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

/**
 * Delete expired and revoked rows. Not scheduled automatically — call it from a cron or
 * a maintenance route. Expired sessions are already refused by validateSession, so this
 * is housekeeping, not a security control.
 */
export async function pruneSessions(): Promise<number> {
  const result = await prisma.session.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date() } },
        { revokedAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1_000) } },
      ],
    },
  });
  return result.count;
}

export { hashToken as hashSessionToken };
