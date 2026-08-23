'use client';

import { useRoomState } from '@/media/room-context';
import { usePreferences } from '@/hooks/use-preferences';
import { remoteAudioPublications } from '@/media/track-access';
import { AudioSurface } from './media-surface';

/**
 * Renders every remote audio track.
 *
 * Mounted once, high in the room tree, and deliberately NOT inside a participant tile:
 * audio must keep playing when a tile scrolls out of view, when the participant list is
 * collapsed, and when the layout switches between share modes. Tying an <audio> element
 * to a visual component is how voice chat mysteriously goes silent on mobile.
 */
export function RoomAudioRenderer() {
  const { room, participants } = useRoomState();
  const { preferences } = usePreferences();

  const entries = remoteAudioPublications(room);

  return (
    <div aria-hidden className="sr-only">
      {entries.map((entry) => {
        const participant = participants.find((view) => view.identity === entry.identity);
        // Voice and that person's game audio share one slider, so turning someone down
        // turns down everything they are sending rather than only half of it.
        const volume = preferences.masterVolume * (participant?.volume ?? 1);

        return (
          <AudioSurface
            key={entry.key}
            track={entry.publication.track}
            volume={volume}
            sinkId={preferences.audioOutputId}
          />
        );
      })}
    </div>
  );
}
