import { describe, expect, it } from 'vitest';
import {
  newInviteId,
  newRoomId,
  newUserId,
  normalizeInviteCode,
  randomToken,
} from '@gameroom/database';

describe('randomToken', () => {
  it('returns the requested length', () => {
    for (const length of [1, 8, 20, 22, 40, 64]) {
      expect(randomToken(length)).toHaveLength(length);
    }
  });

  it('uses only Crockford base32 symbols', () => {
    // No I, L, O or U: those are the characters people mistype when reading a code aloud.
    for (let i = 0; i < 200; i += 1) {
      expect(randomToken(32)).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/);
    }
  });

  it('does not repeat across many draws', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2_000; i += 1) seen.add(randomToken(22));
    expect(seen.size).toBe(2_000);
  });
});

describe('prefixed ids', () => {
  it('tags each entity so a stray id is identifiable in a log', () => {
    expect(newUserId()).toMatch(/^usr_[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(newRoomId()).toMatch(/^rm_[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(newInviteId()).toMatch(/^inv_[0-9A-HJKMNP-TV-Z]{20}$/);
  });

  it('generates unguessable room ids', () => {
    const ids = new Set(Array.from({ length: 1_000 }, newRoomId));
    expect(ids.size).toBe(1_000);
  });
});

describe('normalizeInviteCode', () => {
  it('upper-cases and trims', () => {
    expect(normalizeInviteCode('  abc123  ')).toBe('ABC123');
  });

  it('forgives the characters Crockford base32 deliberately excludes', () => {
    // Someone reading a code over voice chat says "oh" for 0 and "eye"/"ell" for 1.
    expect(normalizeInviteCode('OI L1')).toBe('0111');
  });

  it('strips punctuation people paste in from chat clients', () => {
    expect(normalizeInviteCode('ABC-123_XY')).toBe('ABC123XY');
  });

  it('survives an empty or junk string without throwing', () => {
    expect(normalizeInviteCode('')).toBe('');
    expect(normalizeInviteCode('!!!')).toBe('');
  });
});
