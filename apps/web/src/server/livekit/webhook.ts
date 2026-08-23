import 'server-only';
import { WebhookReceiver } from 'livekit-server-sdk';
import { getEnv } from '../env';
import { log } from '../logger';
import { markAbsent, markPresent, clearRoomPresence } from '../presence';
import { touchMembership } from '../services/room-service';
import { recordAudit } from '../audit';

/**
 * LiveKit webhook handling.
 *
 * LiveKit is the authority on who is actually connected. Rather than having the browser
 * tell us "I joined" (which a client could lie about, and which is lost when a laptop
 * lid closes), the SFU pushes these events server-to-server. That makes presence
 * trustworthy and self-healing: a participant whose network dies produces a
 * `participant_left` from LiveKit's side even though their browser never said anything.
 *
 * Authentication is by signature, not cookie: the body is signed with the LiveKit API
 * secret and verified by the SDK. This route is therefore exempt from CSRF (there is no
 * ambient credential to abuse) but must NEVER trust an unverified body.
 */

const logger = log('livekit-webhook');

const globalForReceiver = globalThis as unknown as { __gameroomWebhookReceiver?: WebhookReceiver };

function getReceiver(): WebhookReceiver {
  if (!globalForReceiver.__gameroomWebhookReceiver) {
    const env = getEnv();
    globalForReceiver.__gameroomWebhookReceiver = new WebhookReceiver(
      env.LIVEKIT_API_KEY,
      env.LIVEKIT_API_SECRET,
    );
  }
  return globalForReceiver.__gameroomWebhookReceiver;
}

/** Recover our room id from the LiveKit room name (`gr_<roomId>`). */
export function roomIdFromLiveKitName(name: string): string | null {
  if (!name.startsWith('gr_')) return null;
  const id = name.slice(3);
  return id.length > 0 ? id : null;
}

export interface WebhookOutcome {
  event: string;
  handled: boolean;
}

/**
 * Verify and apply a webhook payload.
 * Throws when the signature does not verify; returns an outcome otherwise.
 */
export async function handleLiveKitWebhook(
  rawBody: string,
  authHeader: string | null,
): Promise<WebhookOutcome> {
  if (!authHeader) {
    throw new Error('missing Authorization header');
  }

  // Throws on a bad signature — the caller turns that into a 401.
  const event = await getReceiver().receive(rawBody, authHeader);

  const livekitRoom = event.room?.name;
  const roomId = livekitRoom ? roomIdFromLiveKitName(livekitRoom) : null;
  const identity = event.participant?.identity;

  if (!roomId) {
    logger.debug({ event: event.event, livekitRoom }, 'webhook for unknown room — ignored');
    return { event: event.event, handled: false };
  }

  switch (event.event) {
    case 'participant_joined': {
      if (!identity) break;
      await markPresent(roomId, identity);
      await touchMembership(roomId, identity);
      await recordAudit({ action: 'room.join', actorId: identity, roomId });
      logger.info({ roomId, identity }, 'participant joined');
      return { event: event.event, handled: true };
    }

    case 'participant_left': {
      if (!identity) break;
      await markAbsent(roomId, identity);
      await touchMembership(roomId, identity);
      await recordAudit({ action: 'room.leave', actorId: identity, roomId });
      logger.info({ roomId, identity }, 'participant left');
      return { event: event.event, handled: true };
    }

    case 'room_finished': {
      // Everyone is gone and LiveKit reaped the room; drop any presence stragglers.
      await clearRoomPresence(roomId);
      logger.info({ roomId }, 'room finished');
      return { event: event.event, handled: true };
    }

    default:
      // track_published / track_unpublished / room_started etc. We deliberately do not
      // mirror track state server-side: the client already learns it over the data
      // channel instantly, and storing it would only add a second source of truth to
      // disagree with LiveKit.
      logger.debug({ event: event.event, roomId }, 'webhook ignored');
      return { event: event.event, handled: false };
  }

  return { event: event.event, handled: false };
}
