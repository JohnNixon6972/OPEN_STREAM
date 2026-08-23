import { Track, type Room, type TrackPublication } from 'livekit-client';

/**
 * Reading live tracks out of the Room.
 *
 * These are plain functions rather than hooks on purpose. The Room is mutable and its
 * contents change without React knowing; what makes this safe is that RoomProvider calls
 * `syncState()` on every track event and always produces fresh arrays, so any component
 * consuming the context re-renders whenever tracks change and then re-reads the current
 * value here. Wrapping these in useMemo would actively break that — the memo would hold a
 * stale publication.
 */

export function findPublication(
  room: Room | null,
  identity: string,
  source: Track.Source,
): TrackPublication | undefined {
  if (!room) return undefined;
  if (room.localParticipant.identity === identity) {
    return room.localParticipant.getTrackPublication(source);
  }
  return room.remoteParticipants.get(identity)?.getTrackPublication(source);
}

/** Locate a screen-share publication by its track SID, across every participant. */
export function findScreenShareBySid(
  room: Room | null,
  sid: string | null,
): TrackPublication | undefined {
  if (!room || !sid) return undefined;

  const local = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
  if (local?.trackSid === sid) return local;

  for (const participant of room.remoteParticipants.values()) {
    const publication = participant.getTrackPublication(Track.Source.ScreenShare);
    if (publication?.trackSid === sid) return publication;
  }
  return undefined;
}

export interface RemoteAudioEntry {
  key: string;
  identity: string;
  publication: TrackPublication;
  source: Track.Source;
}

/**
 * Every remote audio track that should be audible.
 *
 * livekit-client does NOT attach audio to the DOM for you — that is the job of
 * `RoomAudioRenderer` in the official React bindings, which this app does not use. Without
 * an <audio> element per track, subscribed audio arrives and is silently discarded, which
 * is the single most confusing failure mode in a hand-rolled LiveKit integration.
 */
export function remoteAudioPublications(room: Room | null): RemoteAudioEntry[] {
  if (!room) return [];

  const entries: RemoteAudioEntry[] = [];
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      if (publication.kind !== Track.Kind.Audio) continue;
      if (!publication.track) continue;
      entries.push({
        key: `${participant.identity}:${publication.trackSid}`,
        identity: participant.identity,
        publication,
        source: publication.source,
      });
    }
  }
  return entries;
}
