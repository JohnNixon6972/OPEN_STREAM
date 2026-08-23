'use client';

import { useEffect, useRef } from 'react';
import type { Track } from 'livekit-client';
import { cn } from '@/lib/utils';

/**
 * Attaches a LiveKit track to a DOM element.
 *
 * The attach/detach pair in the effect is the whole contract. Detaching on cleanup is not
 * optional housekeeping: LiveKit's adaptiveStream watches the ATTACHED ELEMENT to decide
 * which simulcast layer to request and whether to pause the track entirely. An orphaned
 * element left attached keeps a 1440p stream flowing to a component that unmounted.
 */

interface VideoSurfaceProps {
  track: Track | undefined;
  className?: string;
  /** `contain` letterboxes (right for a screen share); `cover` crops (right for a face). */
  fit?: 'contain' | 'cover';
  mirror?: boolean;
}

export function VideoSurface({
  track,
  className,
  fit = 'contain',
  mirror = false,
}: VideoSurfaceProps) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !track) return;

    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      // Always muted: audio is rendered by AudioSurface so that per-participant volume
      // and output-device selection have a single place to apply. An unmuted video
      // element would also feed a local camera preview straight back into the room.
      muted
      className={cn(
        'size-full',
        fit === 'contain' ? 'object-contain' : 'object-cover',
        mirror && 'scale-x-[-1]',
        className,
      )}
    />
  );
}

interface AudioSurfaceProps {
  track: Track | undefined;
  /** 0-2, where 1 is unity gain. */
  volume: number;
  /** Output device id, where the browser supports choosing one. */
  sinkId?: string | null;
}

export function AudioSurface({ track, volume, sinkId }: AudioSurfaceProps) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // HTMLMediaElement.volume is capped at 1; anything above unity has to come from the
    // WebAudio gain LiveKit applies via participant.setVolume, which RoomProvider does.
    element.volume = Math.min(1, Math.max(0, volume));
  }, [volume]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !sinkId) return;
    if (!('setSinkId' in element)) return;

    void (element as HTMLAudioElement & { setSinkId(id: string): Promise<void> })
      .setSinkId(sinkId)
      .catch(() => {
        // Firefox has no setSinkId, and a stale device id throws. The settings UI already
        // warns about this; silently keeping the default output is the right fallback.
      });
  }, [sinkId]);

  return <audio ref={ref} autoPlay />;
}
