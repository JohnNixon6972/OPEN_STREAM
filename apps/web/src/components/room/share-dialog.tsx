'use client';

import { useState } from 'react';
import { Info, MonitorUp, Volume2 } from 'lucide-react';
import {
  FRAME_RATE_OPTIONS,
  SCREEN_SHARE_PROFILES,
  SCREEN_SHARE_QUALITY_IDS,
  type FrameRateOption,
  type ScreenShareQualityId,
} from '@gameroom/config';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { usePreferences } from '@/hooks/use-preferences';
import { useRoomState } from '@/media/room-context';
import { preferredScreenShareCodec } from '@/media/codec-detection';
import type { ScreenShareContentHint } from '@/media/screen-share';

/**
 * Screen-share configuration (brief §10).
 *
 * Shown BEFORE the browser's picker opens, because once getDisplayMedia is running the
 * encoder parameters are already fixed for that track. The copy is careful to say these
 * are targets: §3 requires the UI to communicate that real quality depends on upload,
 * CPU/GPU, browser and codec support — and promising 4K to someone on a 5 Mbps uplink is
 * how you get a bug report that the app is broken.
 */

const CONTENT_HINTS: { value: ScreenShareContentHint; label: string; detail: string }[] = [
  {
    value: 'motion',
    label: 'Game',
    detail: 'Prioritises smooth motion. Right for almost every game.',
  },
  { value: 'text', label: 'Text / code', detail: 'Prioritises sharp edges over frame rate.' },
];

export function ShareDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { preferences, update } = usePreferences();
  const { startScreenShare, capabilities, localState } = useRoomState();

  const [quality, setQuality] = useState<ScreenShareQualityId>(preferences.screenShareQuality);
  const [fps, setFps] = useState<FrameRateOption>(preferences.screenShareFps);
  const [withAudio, setWithAudio] = useState(preferences.shareSystemAudio);
  const [contentHint, setContentHint] = useState<ScreenShareContentHint>('motion');

  const codec = preferredScreenShareCodec();

  async function start() {
    // Remember the choice so the next share skips straight to the picker mentally.
    update({ screenShareQuality: quality, screenShareFps: fps, shareSystemAudio: withAudio });
    onOpenChange(false);
    await startScreenShare({ quality, fps, withAudio, contentHint });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share your screen</DialogTitle>
          <DialogDescription>
            Pick a target, then choose the screen, window or tab in your browser&rsquo;s picker.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Quality */}
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Quality</legend>
            <div className="grid gap-2">
              {SCREEN_SHARE_QUALITY_IDS.map((id) => {
                const profile = SCREEN_SHARE_PROFILES[id];
                const selected = quality === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setQuality(id)}
                    aria-pressed={selected}
                    className={cn(
                      'rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                      selected
                        ? 'border-primary/60 bg-primary/8'
                        : 'border-border bg-card hover:bg-surface-raised',
                    )}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">{profile.label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {profile.summary} · {profile.advertisedRange}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                      {profile.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Frame rate */}
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Frame rate</legend>
            <div className="flex gap-2">
              {FRAME_RATE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setFps(option)}
                  aria-pressed={fps === option}
                  className={cn(
                    'flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                    fps === option
                      ? 'border-primary/60 bg-primary/8'
                      : 'border-border bg-card hover:bg-surface-raised',
                  )}
                >
                  {option} FPS
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {option === 60 ? 'Smooth — for games' : 'Half the bandwidth'}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          {/* Content type */}
          <fieldset>
            <legend className="mb-2 text-sm font-medium">What are you sharing?</legend>
            <div className="flex gap-2">
              {CONTENT_HINTS.map((hint) => (
                <button
                  key={hint.value}
                  type="button"
                  onClick={() => setContentHint(hint.value)}
                  aria-pressed={contentHint === hint.value}
                  className={cn(
                    'flex-1 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                    contentHint === hint.value
                      ? 'border-primary/60 bg-primary/8'
                      : 'border-border bg-card hover:bg-surface-raised',
                  )}
                >
                  {hint.label}
                  <span className="mt-0.5 block text-xs leading-snug font-normal text-muted-foreground">
                    {hint.detail}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          {/* Audio */}
          <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-card p-3">
            <div className="space-y-1">
              <Label htmlFor="share-audio" className="gap-2">
                <Volume2 className="size-4 text-muted-foreground" aria-hidden />
                Share audio
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {capabilities.screenShareAudio
                  ? 'Tick "Share audio" in the picker too — the browser asks separately.'
                  : `${capabilities.browserName} cannot capture system audio. Your microphone still works.`}
              </p>
            </div>
            <Switch
              id="share-audio"
              checked={withAudio && capabilities.screenShareAudio}
              onCheckedChange={setWithAudio}
              disabled={!capabilities.screenShareAudio}
            />
          </div>

          <Alert variant="info">
            <Info />
            <AlertDescription>
              <p>
                These are targets, not guarantees. What actually goes out depends on your upload
                bandwidth, each viewer&rsquo;s download, your CPU/GPU and browser codec support.
              </p>
              <p className="text-xs">
                This browser will encode with{' '}
                <span className="font-medium text-foreground">
                  {codec ? codec.toUpperCase() : 'whatever WebRTC negotiates'}
                </span>
                . Quality drops automatically if the network struggles, and climbs back when it
                recovers.
              </p>
            </AlertDescription>
          </Alert>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={start} disabled={localState.pending === 'screen'}>
            <MonitorUp /> Choose what to share
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
