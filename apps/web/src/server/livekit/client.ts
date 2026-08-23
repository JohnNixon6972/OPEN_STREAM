import 'server-only';
import { RoomServiceClient } from 'livekit-server-sdk';
import { getEnv, getLiveKitApiUrl } from '../env';
import { log } from '../logger';

/**
 * LiveKit management API.
 *
 * Everything here is BEST-EFFORT by design. The application server's job is auth and
 * tokens; media is LiveKit's job. If LiveKit's REST API is briefly unreachable we must
 * not turn that into "you cannot join a call" — the client can still connect over the
 * signalling WebSocket, and `room.auto_create` in livekit.yaml means the room appears
 * anyway. So these helpers log failures and return a status rather than throwing.
 *
 * The one exception is token generation (token.ts), which is purely local crypto and
 * cannot fail for network reasons.
 */

const logger = log('livekit');

const globalForLiveKit = globalThis as unknown as { __gameroomLiveKit?: RoomServiceClient };

export function getRoomService(): RoomServiceClient {
  if (!globalForLiveKit.__gameroomLiveKit) {
    const env = getEnv();
    globalForLiveKit.__gameroomLiveKit = new RoomServiceClient(
      getLiveKitApiUrl(),
      env.LIVEKIT_API_KEY,
      env.LIVEKIT_API_SECRET,
    );
  }
  return globalForLiveKit.__gameroomLiveKit;
}

/**
 * Create (or update) the LiveKit room so the SFU enforces our participant ceiling.
 *
 * Idempotent: LiveKit returns the existing room if it is already live. Called on every
 * token issue, which is cheap and means a room recreated after an `empty_timeout` sweep
 * gets the right settings again without any bookkeeping on our side.
 */
export async function ensureRoom(
  livekitRoom: string,
  options: { maxParticipants: number },
): Promise<boolean> {
  try {
    await getRoomService().createRoom({
      name: livekitRoom,
      maxParticipants: options.maxParticipants,
      // Keep the room alive briefly after the last person leaves so a reconnect during a
      // brief network blip rejoins the same room instead of a fresh one.
      emptyTimeout: 300,
      departureTimeout: 20,
    });
    return true;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), livekitRoom },
      'ensureRoom failed — relying on LiveKit auto_create',
    );
    return false;
  }
}

/** Forcibly disconnect a participant (kick/ban). */
export async function disconnectParticipant(
  livekitRoom: string,
  identity: string,
): Promise<boolean> {
  try {
    await getRoomService().removeParticipant(livekitRoom, identity);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // "not found" simply means they were not connected — that is a success, not a failure.
    if (/not found|does not exist/i.test(message)) return true;
    logger.warn({ err: message, livekitRoom, identity }, 'removeParticipant failed');
    return false;
  }
}

/** Tear down the media room when the application room is deleted. */
export async function destroyRoom(livekitRoom: string): Promise<boolean> {
  try {
    await getRoomService().deleteRoom(livekitRoom);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/not found|does not exist/i.test(message)) return true;
    logger.warn({ err: message, livekitRoom }, 'deleteRoom failed');
    return false;
  }
}

/** Identities currently connected, per LiveKit itself. Empty array on failure. */
export async function listConnectedIdentities(livekitRoom: string): Promise<string[]> {
  try {
    const participants = await getRoomService().listParticipants(livekitRoom);
    return participants.map((participant) => participant.identity);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), livekitRoom },
      'listParticipants failed',
    );
    return [];
  }
}
