'use client';

import { MonitorPlay, MonitorUp, Volume2, VolumeX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRoomState } from '@/media/room-context';
import { findScreenShareBySid } from '@/media/track-access';
import { VideoSurface } from './media-surface';
import { CameraTile } from './camera-tile';
import { ShareSwitcher } from './share-switcher';

/**
 * The main viewing area.
 *
 * Three layouts, chosen by what is actually happening rather than by a user setting:
 *
 *   nothing shared  → participant tiles fill the space (it is a voice call)
 *   one+ shares     → the featured share dominates; participants shrink to a filmstrip
 *
 * The share is rendered with object-contain on a near-black backdrop. Cropping a game to
 * fill the viewport would cut off exactly the HUD corners people are trying to show.
 */
export function Stage({ onStartShare }: { onStartShare: () => void }) {
  const {
    room,
    participants,
    screenShares,
    featuredShareId,
    setFeaturedShare,
    adaptive,
    localState,
  } = useRoomState();

  const featured = screenShares.find((share) => share.id === featuredShareId) ?? screenShares[0];
  const publication = findScreenShareBySid(room, featured?.id ?? null);

  if (!featured) {
    return (
      <div className="flex size-full flex-col gap-4 p-4">
        <div className="grid flex-1 auto-rows-fr grid-cols-1 place-content-center gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {participants.map((participant) => (
            <CameraTile key={participant.identity} participant={participant} />
          ))}
        </div>

        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-8 text-center">
          <MonitorUp className="size-6 text-muted-foreground" aria-hidden />
          <div className="space-y-1">
            <p className="text-sm font-medium">Nobody is sharing yet</p>
            <p className="text-xs text-muted-foreground">
              Share your game and everyone here sees it at up to 1440p60.
            </p>
          </div>
          <Button onClick={onStartShare} disabled={localState.pending === 'screen'}>
            <MonitorUp /> Share your screen
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex size-full flex-col gap-3 p-3">
      <div className="stage-surface relative min-h-0 flex-1 overflow-hidden rounded-xl border border-border">
        <VideoSurface track={publication?.track} fit="contain" />

        {/* Overlay: who, at what quality. Sits above the video but never over its centre. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center gap-2 bg-gradient-to-b from-black/60 to-transparent px-4 py-3">
          <Badge variant="live" className="gap-1.5 backdrop-blur-sm">
            <span className="size-1.5 animate-live-pulse rounded-full bg-live" />
            {featured.isLocal ? 'You are sharing' : `${featured.participantName}'s screen`}
          </Badge>

          {featured.isLocal && (
            <Badge
              variant="outline"
              className="gap-1.5 border-white/25 bg-black/40 text-white/90 backdrop-blur-sm"
            >
              <MonitorPlay className="size-3" aria-hidden />
              {adaptive.label}
            </Badge>
          )}

          <Badge
            variant="outline"
            className="gap-1.5 border-white/25 bg-black/40 text-white/90 backdrop-blur-sm"
          >
            {featured.hasAudio ? (
              <>
                <Volume2 className="size-3" aria-hidden /> With audio
              </>
            ) : (
              <>
                <VolumeX className="size-3" aria-hidden /> No audio
              </>
            )}
          </Badge>
        </div>

        {!publication?.track && (
          <div className="absolute inset-0 grid place-items-center">
            <p className="text-sm text-muted-foreground">Connecting to the stream…</p>
          </div>
        )}
      </div>

      <ShareSwitcher shares={screenShares} featuredId={featured.id} onSelect={setFeaturedShare} />

      {/* Filmstrip. Scrolls horizontally rather than wrapping, so the share never shrinks. */}
      {participants.length > 0 && (
        <div className="scrollbar-slim flex shrink-0 gap-2 overflow-x-auto pb-1">
          {participants.map((participant) => (
            <CameraTile
              key={participant.identity}
              participant={participant}
              className="w-40 shrink-0 sm:w-48"
            />
          ))}
        </div>
      )}
    </div>
  );
}
