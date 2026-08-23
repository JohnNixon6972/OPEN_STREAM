import { describe, expect, it } from 'vitest';
import { INVITE, ROOM, USER } from '@gameroom/config';
import {
  createInviteSchema,
  createRoomSchema,
  loginSchema,
  registerSchema,
  roomNameSchema,
  updateRoomSchema,
} from '@/lib/schemas';

describe('registerSchema', () => {
  const valid = {
    username: 'night_owl',
    email: 'Player@Example.COM',
    password: 'a-good-passphrase',
  };

  it('accepts a reasonable signup', () => {
    expect(registerSchema.parse(valid).username).toBe('night_owl');
  });

  it('normalises email to lowercase so uniqueness is case-insensitive', () => {
    expect(registerSchema.parse(valid).email).toBe('player@example.com');
  });

  it('rejects a malformed email', () => {
    expect(registerSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, email: 'a@b' }).success).toBe(false);
  });

  it('enforces the minimum password length', () => {
    const short = 'x'.repeat(USER.passwordMinLength - 1);
    expect(registerSchema.safeParse({ ...valid, password: short }).success).toBe(false);
  });

  it('rejects an absurdly long password rather than hashing it', () => {
    const long = 'x'.repeat(USER.passwordMaxLength + 1);
    expect(registerSchema.safeParse({ ...valid, password: long }).success).toBe(false);
  });

  it('rejects usernames with spaces or symbols that would break mentions later', () => {
    for (const username of ['has space', 'sym$bol', 'sla/sh', '<script>', 'a']) {
      expect(registerSchema.safeParse({ ...valid, username }).success).toBe(false);
    }
  });

  it('rejects usernames that start or end with punctuation', () => {
    expect(registerSchema.safeParse({ ...valid, username: '_leading' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, username: 'trailing.' }).success).toBe(false);
  });

  it('accepts dots, dashes and underscores in the middle', () => {
    expect(registerSchema.safeParse({ ...valid, username: 'a.b-c_d1' }).success).toBe(true);
  });

  it('enforces the username length bounds', () => {
    const tooLong = 'a'.repeat(USER.usernameMaxLength + 1);
    expect(registerSchema.safeParse({ ...valid, username: tooLong }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('does not apply password complexity rules', () => {
    // A user whose password predates a policy change must still be able to log in.
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'x' }).success).toBe(true);
  });

  it('still requires a password to be present', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
  });
});

describe('roomNameSchema', () => {
  it('trims surrounding whitespace', () => {
    expect(roomNameSchema.parse('  Friday Gaming  ')).toBe('Friday Gaming');
  });

  it('rejects an empty or whitespace-only name', () => {
    expect(roomNameSchema.safeParse('   ').success).toBe(false);
  });

  it('rejects control characters that render as invisible junk', () => {
    expect(roomNameSchema.safeParse(`Bad${'\u0007'}Name`).success).toBe(false);
    expect(roomNameSchema.safeParse('Line\nBreak').success).toBe(false);
  });

  it('allows emoji and non-latin scripts', () => {
    expect(roomNameSchema.safeParse('🎮 ゲーム部屋').success).toBe(true);
  });

  it('enforces the maximum length', () => {
    expect(roomNameSchema.safeParse('a'.repeat(ROOM.nameMaxLength + 1)).success).toBe(false);
  });
});

describe('createRoomSchema', () => {
  it('defaults capacity when omitted', () => {
    expect(createRoomSchema.parse({ name: 'Squad' }).maxParticipants).toBe(
      ROOM.defaultMaxParticipants,
    );
  });

  it('refuses a capacity above the hard ceiling', () => {
    const result = createRoomSchema.safeParse({
      name: 'Squad',
      maxParticipants: ROOM.maxParticipantsCeiling + 1,
    });
    expect(result.success).toBe(false);
  });

  it('refuses a single-person room', () => {
    expect(createRoomSchema.safeParse({ name: 'Squad', maxParticipants: 1 }).success).toBe(false);
  });

  it('refuses a fractional capacity', () => {
    expect(createRoomSchema.safeParse({ name: 'Squad', maxParticipants: 4.5 }).success).toBe(false);
  });
});

describe('updateRoomSchema', () => {
  it('accepts a partial update', () => {
    expect(updateRoomSchema.safeParse({ name: 'Renamed' }).success).toBe(true);
    expect(updateRoomSchema.safeParse({ maxParticipants: 8 }).success).toBe(true);
  });

  it('rejects an empty update rather than issuing a pointless write', () => {
    expect(updateRoomSchema.safeParse({}).success).toBe(false);
  });
});

describe('createInviteSchema', () => {
  it('applies sensible defaults', () => {
    const result = createInviteSchema.parse({});
    expect(result.expiresInHours).toBe(INVITE.defaultTtlHours);
    expect(result.maxUses).toBe(INVITE.defaultMaxUses);
  });

  it('allows a never-expiring, unlimited-use link explicitly', () => {
    const result = createInviteSchema.parse({ expiresInHours: null, maxUses: null });
    expect(result.expiresInHours).toBeNull();
    expect(result.maxUses).toBeNull();
  });

  it('caps how far in the future an invite may live', () => {
    expect(createInviteSchema.safeParse({ expiresInHours: INVITE.maxTtlHours + 1 }).success).toBe(
      false,
    );
  });

  it('caps the number of uses', () => {
    expect(createInviteSchema.safeParse({ maxUses: INVITE.maxUsesCeiling + 1 }).success).toBe(
      false,
    );
    expect(createInviteSchema.safeParse({ maxUses: 0 }).success).toBe(false);
  });
});
