'use client';

import { Track } from 'livekit-client';
import { MicOff } from 'lucide-react';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useRoomState } from '@/media/room-context';
import { findPublication } from '@/media/track-access';
import type { ParticipantView } from '@/media/types';
import { VideoSurface } from './media-surface';

/**
 * A participant tile.
 *
 * Falls back to a large avatar when the camera is off rather than showing a black
 * rectangle — an empty tile reads as "broken", an avatar reads as "camera off", and the
 * difference matters when someone is troubleshooting.
 */
export function CameraTile({
  participant,
  className,
}: {
  participant: ParticipantView;
  className?: string;
}) {
  const { room } = useRoomState();
  const publication = findPublication(room, participant.identity, Track.Source.Camera);
  const hasVideo = Boolean(publication?.track) && participant.cameraEnabled;

  return (
    <div
      className={cn(
        'group relative aspect-video overflow-hidden rounded-lg border bg-surface transition-colors',
        participant.isSpeaking ? 'border-primary/70' : 'border-border',
        className,
      )}
    >
      {hasVideo ? (
        <VideoSurface track={publication?.track} fit="cover" mirror={participant.isLocal} />
      ) : (
        <div className="stage-surface flex size-full items-center justify-center">
          <Avatar
            className={cn(
              'size-14 ring-offset-4 ring-offset-stage transition-shadow',
              participant.isSpeaking && 'ring-2 ring-primary',
            )}
          >
            {participant.avatarUrl && <AvatarImage src={participant.avatarUrl} alt="" />}
            <AvatarFallback className="text-base">{initials(participant.name)}</AvatarFallback>
          </Avatar>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-2.5 py-2">
        <span className="truncate text-xs font-medium text-white drop-shadow">
          {participant.name}
          {participant.isLocal && ' (you)'}
        </span>
        {!participant.micEnabled && (
          <MicOff className="size-3 shrink-0 text-red-400 drop-shadow" aria-label="Muted" />
        )}
      </div>
    </div>
  );
}
