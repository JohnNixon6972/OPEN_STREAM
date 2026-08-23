import { describe, expect, it } from 'vitest';
import { prisma } from '@gameroom/database';
import { authenticate, registerUser } from '@/server/services/user-service';
import {
  createSession,
  hashSessionToken,
  pruneSessions,
  revokeAllSessions,
  revokeSession,
  validateSession,
} from '@/server/auth/session';
import { isApiError } from '@/server/api/errors';
import { makeUser } from './factories';

const credentials = {
  username: 'NightOwl',
  email: 'night@example.test',
  password: 'a-good-passphrase',
};

describe('registerUser', () => {
  it('creates an account and never stores the plaintext password', async () => {
    const user = await registerUser(credentials);

    expect(user.username).toBe('NightOwl');
    expect(user.email).toBe('night@example.test');
    expect(user.passwordHash).not.toContain(credentials.password);
    expect(user.passwordHash).toMatch(/^\$2[aby]?\$/);
  });

  it('stores a lowercase copy of the username for case-insensitive uniqueness', async () => {
    const user = await registerUser(credentials);
    expect(user.usernameLower).toBe('nightowl');
  });

  it('rejects a duplicate email with a field-level error', async () => {
    await registerUser(credentials);
    try {
      await registerUser({ ...credentials, username: 'Different' });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.code).toBe('conflict');
        expect(error.fields?.email).toBeTruthy();
      }
    }
  });

  it('rejects a username that differs only by case', async () => {
    await registerUser(credentials);
    try {
      await registerUser({ ...credentials, username: 'nightowl', email: 'other@example.test' });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) expect(error.fields?.username).toBeTruthy();
    }
  });

  it('allows two accounts with genuinely different names', async () => {
    await registerUser(credentials);
    const second = await registerUser({
      username: 'DayOwl',
      email: 'day@example.test',
      password: 'another-good-passphrase',
    });
    expect(second.id).toBeTruthy();
    expect(await prisma.user.count()).toBe(2);
  });
});

describe('authenticate', () => {
  it('accepts correct credentials', async () => {
    await registerUser(credentials);
    const user = await authenticate(credentials.email, credentials.password);
    expect(user?.email).toBe(credentials.email);
  });

  it('rejects a wrong password', async () => {
    await registerUser(credentials);
    expect(await authenticate(credentials.email, 'wrong-password')).toBeNull();
  });

  it('returns null — not an error — for an unknown account', async () => {
    // Same shape of answer as a wrong password, so the form is not an existence oracle.
    expect(await authenticate('nobody@example.test', 'whatever')).toBeNull();
  });

  it('takes comparable time whether or not the account exists', async () => {
    await registerUser(credentials);

    const timeIt = async (email: string) => {
      const start = performance.now();
      await authenticate(email, 'some-wrong-password');
      return performance.now() - start;
    };

    const existing = await timeIt(credentials.email);
    const missing = await timeIt('nobody@example.test');

    // Without the dummy-hash comparison the missing-account path skips bcrypt entirely
    // and returns an order of magnitude faster. Allow generous slack for CI noise.
    const ratio = Math.max(existing, missing) / Math.max(1, Math.min(existing, missing));
    expect(ratio).toBeLessThan(5);
  });
});

describe('sessions', () => {
  it('issues a token that resolves back to the user', async () => {
    const user = await makeUser();
    const session = await createSession(user.id, { userAgent: 'vitest', ipHash: 'hash' });

    const resolved = await validateSession(session.token);
    expect(resolved?.id).toBe(user.id);
    expect(resolved?.username).toBe(user.username);
  });

  it('stores only a hash of the token, never the token itself', async () => {
    const user = await makeUser();
    const session = await createSession(user.id);

    const rows = await prisma.session.findMany();
    expect(rows).toHaveLength(1);
    // A database dump must not be replayable as a login.
    expect(rows[0]?.tokenHash).not.toBe(session.token);
    expect(rows[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never exposes the password hash through a session lookup', async () => {
    const user = await makeUser();
    const session = await createSession(user.id);
    const resolved = await validateSession(session.token);

    expect(JSON.stringify(resolved)).not.toContain('passwordHash');
    expect(Object.keys(resolved ?? {})).not.toContain('passwordHash');
  });

  it('rejects a forged or unknown token', async () => {
    expect(await validateSession('totally-made-up')).toBeNull();
    expect(await validateSession('')).toBeNull();
    expect(await validateSession(undefined)).toBeNull();
    expect(await validateSession(null)).toBeNull();
  });

  it('rejects a revoked token immediately', async () => {
    const user = await makeUser();
    const session = await createSession(user.id);

    await revokeSession(session.token);
    expect(await validateSession(session.token)).toBeNull();
  });

  it('rejects an expired token', async () => {
    const user = await makeUser();
    const session = await createSession(user.id);

    await prisma.session.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    expect(await validateSession(session.token)).toBeNull();
  });

  it('revokes every session for a user at once', async () => {
    const user = await makeUser();
    const a = await createSession(user.id);
    const b = await createSession(user.id);

    const count = await revokeAllSessions(user.id);
    expect(count).toBe(2);
    expect(await validateSession(a.token)).toBeNull();
    expect(await validateSession(b.token)).toBeNull();
  });

  it('leaves other users’ sessions alone', async () => {
    const alice = await makeUser();
    const bob = await makeUser();
    const aliceSession = await createSession(alice.id);
    const bobSession = await createSession(bob.id);

    await revokeAllSessions(alice.id);
    expect(await validateSession(aliceSession.token)).toBeNull();
    expect(await validateSession(bobSession.token)).not.toBeNull();
  });

  it('cascades session deletion when the user is deleted', async () => {
    const user = await makeUser();
    await createSession(user.id);

    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.session.count()).toBe(0);
  });

  it('prunes expired rows without touching live ones', async () => {
    const user = await makeUser();
    const live = await createSession(user.id);
    const doomed = await createSession(user.id);

    await prisma.session.updateMany({
      where: { tokenHash: hashSessionToken(doomed.token) },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    expect(await pruneSessions()).toBe(1);
    expect(await validateSession(live.token)).not.toBeNull();
    expect(await prisma.session.count()).toBe(1);
  });
});
