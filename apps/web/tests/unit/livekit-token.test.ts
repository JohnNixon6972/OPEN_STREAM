import { describe, expect, it } from 'vitest';
import { createLiveKitToken } from '@/server/livekit/token';

/**
 * The token endpoint is the security boundary for the entire media layer, so these tests
 * decode the JWT and assert on the CLAIMS rather than trusting that the SDK was called
 * correctly. A grant that silently widened — roomAdmin creeping in, or a missing room
 * restriction — would be invisible at any other level.
 */

interface DecodedGrant {
  video?: {
    room?: string;
    roomJoin?: boolean;
    canPublish?: boolean;
    canSubscribe?: boolean;
    canPublishData?: boolean;
    roomAdmin?: boolean;
    roomCreate?: boolean;
    hidden?: boolean;
  };
  sub?: string;
  name?: string;
  metadata?: string;
  exp?: number;
  iat?: number;
  iss?: string;
}

function decode(jwt: string): DecodedGrant {
  const payload = jwt.split('.')[1];
  if (!payload) throw new Error('malformed JWT');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as DecodedGrant;
}

const subject = { userId: 'usr_abc', username: 'NightOwl', avatarUrl: null };

describe('createLiveKitToken', () => {
  it('produces a three-part signed JWT', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    expect(result.token.split('.')).toHaveLength(3);
  });

  it('scopes the grant to exactly one room', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const claims = decode(result.token);
    expect(claims.video?.room).toBe('gr_room1');
    expect(claims.video?.roomJoin).toBe(true);
  });

  it('uses the stable user id as identity so a reconnect replaces the old session', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const claims = decode(result.token);
    expect(claims.sub).toBe('usr_abc');
    expect(result.identity).toBe('usr_abc');
    expect(claims.name).toBe('NightOwl');
  });

  it('never grants room administration or creation to a client', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const claims = decode(result.token);
    // With roomAdmin a participant could mute or eject anyone in the room.
    expect(claims.video?.roomAdmin).toBeFalsy();
    expect(claims.video?.roomCreate).toBeFalsy();
    expect(claims.video?.hidden).toBeFalsy();
  });

  it('honours a read-only grant', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: false,
    });
    const claims = decode(result.token);
    expect(claims.video?.canPublish).toBe(false);
    // Still able to watch and hear.
    expect(claims.video?.canSubscribe).toBe(true);
    expect(result.canPublish).toBe(false);
  });

  it('expires, and within a session-shaped window', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const claims = decode(result.token);
    expect(claims.exp).toBeTypeOf('number');

    const lifetimeSeconds = (claims.exp ?? 0) - Math.floor(Date.now() / 1000);
    // Long enough to survive a reconnect mid-session, short enough that a leaked token
    // is not a permanent key to the room.
    expect(lifetimeSeconds).toBeGreaterThan(60 * 60);
    expect(lifetimeSeconds).toBeLessThanOrEqual(6 * 60 * 60 + 5);
  });

  it('carries only non-sensitive participant metadata', async () => {
    const result = await createLiveKitToken({
      subject: { ...subject, avatarUrl: 'https://example.com/a.png' },
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const claims = decode(result.token);
    const metadata = JSON.parse(claims.metadata ?? '{}') as Record<string, unknown>;
    expect(metadata).toEqual({ avatarUrl: 'https://example.com/a.png' });
    // Metadata is broadcast to every other participant — no email, no session data.
    expect(JSON.stringify(metadata)).not.toContain('@');
  });

  it('never embeds the API secret in the token payload', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    const [header, payload] = result.token.split('.');
    const decoded = `${Buffer.from(header ?? '', 'base64url')}${Buffer.from(payload ?? '', 'base64url')}`;
    expect(decoded).not.toContain(process.env.LIVEKIT_API_SECRET);
  });

  it('returns the browser-facing URL, not the internal one', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    expect(result.url).toBe('ws://localhost:7880');
  });

  it('omits ICE servers when TURN is not configured', async () => {
    const result = await createLiveKitToken({
      subject,
      livekitRoom: 'gr_room1',
      maxParticipants: 10,
      canPublish: true,
    });
    // Empty means "leave LiveKit's own ICE list alone" — overriding it would DISCARD the
    // servers LiveKit supplies during signalling.
    expect(result.iceServers).toEqual([]);
  });

  it('issues a distinct token per room for the same user', async () => {
    const [a, b] = await Promise.all([
      createLiveKitToken({ subject, livekitRoom: 'gr_a', maxParticipants: 10, canPublish: true }),
      createLiveKitToken({ subject, livekitRoom: 'gr_b', maxParticipants: 10, canPublish: true }),
    ]);
    expect(decode(a.token).video?.room).toBe('gr_a');
    expect(decode(b.token).video?.room).toBe('gr_b');
    expect(a.token).not.toBe(b.token);
  });
});
