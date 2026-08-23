import 'server-only';
import { AccessToken, type VideoGrant } from 'livekit-server-sdk';
import { getEnv, getLiveKitClientUrl } from '../env';
import type { IceServerDto, LiveKitTokenDto } from '@/types/api';

/**
 * LiveKit access tokens.
 *
 * A LiveKit token is a signed JWT carrying a grant. It is the ONLY thing standing between
 * a client and a media room, which makes this function the security boundary for the
 * entire media layer. Three rules:
 *
 *  1. The API secret never leaves the server. It is used here to sign and nowhere else.
 *  2. The grant is scoped to exactly one room and one identity. There is no wildcard.
 *  3. Callers must have already proven membership — this module does not check
 *     authorisation, it only encodes a decision that was made upstream. See
 *     app/api/livekit/token/route.ts for the checks.
 *
 * TTL is 6 hours: long enough to outlive a gaming session (the token must remain valid
 * for automatic reconnection after a network drop) but short enough that a leaked token
 * is not a permanent key to the room.
 */

const TOKEN_TTL_SECONDS = 6 * 60 * 60;

export interface TokenSubject {
  userId: string;
  username: string;
  avatarUrl: string | null;
}

export interface TokenRequest {
  subject: TokenSubject;
  livekitRoom: string;
  maxParticipants: number;
  canPublish: boolean;
}

/** Metadata LiveKit mirrors to every other participant. Public — keep it non-sensitive. */
export interface ParticipantMetadata {
  avatarUrl: string | null;
}

export async function createLiveKitToken(request: TokenRequest): Promise<LiveKitTokenDto> {
  const env = getEnv();

  const metadata: ParticipantMetadata = { avatarUrl: request.subject.avatarUrl };

  const accessToken = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    // Identity is the stable user id, so a reconnect replaces the old session rather than
    // producing a duplicate ghost participant. It also means a second tab kicks the first,
    // which is the behaviour you want in a voice room.
    identity: request.subject.userId,
    name: request.subject.username,
    metadata: JSON.stringify(metadata),
    ttl: TOKEN_TTL_SECONDS,
  });

  const grant: VideoGrant = {
    roomJoin: true,
    room: request.livekitRoom,
    canPublish: request.canPublish,
    canSubscribe: true,
    // Data messages power future features (reactions, chat) and cost nothing to allow.
    canPublishData: true,
    // Lets a participant advertise their own state (e.g. "sharing 1440p") to the room.
    canUpdateOwnMetadata: true,
    // Explicitly denied: room admin would let a client kick others or mute them.
    roomAdmin: false,
    roomCreate: false,
    hidden: false,
  };

  accessToken.addGrant(grant);

  return {
    token: await accessToken.toJwt(),
    url: getLiveKitClientUrl(),
    roomName: request.livekitRoom,
    identity: request.subject.userId,
    iceServers: buildIceServers(),
    maxParticipants: request.maxParticipants,
    canPublish: request.canPublish,
  };
}

/**
 * Extra ICE servers handed to the browser.
 *
 * Normally empty: LiveKit distributes its own ICE server list (including any TURN
 * configured in livekit.yaml) during signalling, and that is the path we recommend.
 * This exists for deployments that want to rotate TURN credentials from the app's
 * environment without restarting the SFU. When empty, the client leaves LiveKit's own
 * list untouched — which is important, because overriding it would DISCARD LiveKit's
 * servers rather than adding to them.
 */
function buildIceServers(): IceServerDto[] {
  const env = getEnv();
  if (!env.TURN_SERVER_URL) return [];

  const server: IceServerDto = { urls: [env.TURN_SERVER_URL] };
  if (env.TURN_USERNAME) server.username = env.TURN_USERNAME;
  if (env.TURN_PASSWORD) server.credential = env.TURN_PASSWORD;
  return [server];
}
