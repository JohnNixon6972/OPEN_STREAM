import { describe, expect, it } from 'vitest';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  needsRehash,
  safeEqual,
  verifyPassword,
} from '@/server/auth/password';

describe('password hashing', () => {
  it('verifies a correct password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    await expect(verifyPassword('Correct horse battery staple', hash)).resolves.toBe(false);
  });

  it('produces a different hash every time (salted)', async () => {
    const a = await hashPassword('same password');
    const b = await hashPassword('same password');
    expect(a).not.toBe(b);
    await expect(verifyPassword('same password', a)).resolves.toBe(true);
    await expect(verifyPassword('same password', b)).resolves.toBe(true);
  });

  it('distinguishes long passwords past bcrypt’s 72-byte limit', async () => {
    // Without SHA-256 pre-hashing these two would collide: bcrypt silently truncates.
    const base = 'a'.repeat(72);
    const hash = await hashPassword(`${base}X`);
    await expect(verifyPassword(`${base}Y`, hash)).resolves.toBe(false);
    await expect(verifyPassword(`${base}X`, hash)).resolves.toBe(true);
  });

  it('handles a 200-character passphrase', async () => {
    const long = 'correct horse battery staple '.repeat(7).slice(0, 200);
    const hash = await hashPassword(long);
    await expect(verifyPassword(long, hash)).resolves.toBe(true);
  });

  it('handles unicode without mangling it', async () => {
    const password = 'pässwörd-你好-🎮';
    const hash = await hashPassword(password);
    await expect(verifyPassword(password, hash)).resolves.toBe(true);
  });

  it('treats a corrupt stored hash as a failed login, not a crash', async () => {
    await expect(verifyPassword('anything', 'not-a-bcrypt-hash')).resolves.toBe(false);
    await expect(verifyPassword('anything', '')).resolves.toBe(false);
  });

  it('never matches the dummy hash used for unknown accounts', async () => {
    await expect(verifyPassword('', DUMMY_PASSWORD_HASH)).resolves.toBe(false);
    await expect(verifyPassword('password', DUMMY_PASSWORD_HASH)).resolves.toBe(false);
  });

  it('does not leak whether an account exists via hash format', () => {
    expect(DUMMY_PASSWORD_HASH).toMatch(/^\$2[aby]?\$12\$/);
  });
});

describe('needsRehash', () => {
  it('accepts hashes at the current cost', async () => {
    const hash = await hashPassword('whatever');
    expect(needsRehash(hash)).toBe(false);
  });

  it('flags hashes produced with a weaker cost', () => {
    expect(needsRehash('$2b$08$abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz12')).toBe(true);
  });

  it('flags anything unparseable so it gets replaced', () => {
    expect(needsRehash('garbage')).toBe(true);
  });
});

describe('safeEqual', () => {
  it('matches identical strings', () => {
    expect(safeEqual('abc123', 'abc123')).toBe(true);
  });

  it('rejects different strings of equal length', () => {
    expect(safeEqual('abc123', 'abc124')).toBe(false);
  });

  it('rejects different lengths without throwing', () => {
    expect(safeEqual('short', 'much longer value')).toBe(false);
    expect(safeEqual('', 'x')).toBe(false);
  });
});
