'use client';

import { useEffect, useRef, useState } from 'react';
import { CameraOff, Loader2 } from 'lucide-react';
import { CAMERA_PROFILE } from '@gameroom/config';
import { describeMediaError, type DescribedMediaError } from '@/media/errors';

/**
 * Local camera preview for the pre-join screen.
 *
 * Uses its own getUserMedia stream because there is no Room yet. Mirrored, like every
 * self-view: people expect to see themselves as in a mirror, and an un-mirrored preview
 * reads as subtly wrong even to viewers who cannot say why.
 */
export function CameraPreview({
  deviceId,
  enabled,
}: {
  deviceId: string | null;
  enabled: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // One state value with three phases instead of separate `loading` and `error` flags:
  // it is only ever written from the async capture path, so nothing is set synchronously
  // inside the effect body (which would cascade a second render on every toggle).
  const [phase, setPhase] = useState<
    { status: 'idle' } | { status: 'live' } | { status: 'failed'; error: DescribedMediaError }
  >({ status: 'idle' });

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let stream: MediaStream | null = null;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            width: { ideal: CAMERA_PROFILE.width },
            height: { ideal: CAMERA_PROFILE.height },
            frameRate: { ideal: CAMERA_PROFILE.fps },
          },
        });

        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }

        if (videoRef.current) videoRef.current.srcObject = stream;
        setPhase({ status: 'live' });
      } catch (cause) {
        if (!cancelled) setPhase({ status: 'failed', error: describeMediaError(cause, 'camera') });
      }
    }

    void start();

    // Captured now: by the time cleanup runs, videoRef.current may already point at a
    // different element (or null) after a re-render.
    const element = videoRef.current;

    return () => {
      cancelled = true;
      if (stream) for (const track of stream.getTracks()) track.stop();
      if (element) element.srcObject = null;
    };
  }, [deviceId, enabled]);

  // Derived, so turning the camera off clears a stale error without a setState.
  const error = enabled && phase.status === 'failed' ? phase.error : null;
  const loading = enabled && phase.status === 'idle';

  return (
    <div className="stage-surface relative aspect-video w-full overflow-hidden rounded-lg border border-border">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`size-full scale-x-[-1] object-cover transition-opacity ${enabled && !error ? 'opacity-100' : 'opacity-0'}`}
      />

      {(!enabled || error) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
          <CameraOff className="size-6 text-muted-foreground" aria-hidden />
          <p className="text-xs text-muted-foreground">{error ? error.message : 'Camera is off'}</p>
        </div>
      )}

      {loading && enabled && !error && (
        <div className="absolute inset-0 grid place-items-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
        </div>
      )}
    </div>
  );
}
