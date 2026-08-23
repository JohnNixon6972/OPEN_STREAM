'use client';

import { useState } from 'react';
import { KEYBOARD_SHORTCUTS } from '@gameroom/config';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePreferences } from '@/hooks/use-preferences';
import { useMicrophoneTest } from '@/hooks/use-microphone-test';
import { useRoomState } from '@/media/room-context';
import { DeviceSelect } from './device-select';
import { MicMeter } from './mic-meter';

/**
 * In-room settings.
 *
 * Device changes apply to the LIVE room immediately via room.switchActiveDevice, which
 * republishes the track under the hood — so a user who plugs in a headset mid-call fixes
 * it here without leaving. Everything else is a local preference and is persisted.
 */
export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { preferences, update } = usePreferences();
  const { room, capabilities } = useRoomState();
  const [testing, setTesting] = useState(false);
  const { level, error: micError } = useMicrophoneTest(preferences.audioInputId, testing && open);

  async function changeDevice(kind: MediaDeviceKind, deviceId: string | null) {
    if (kind === 'audioinput') update({ audioInputId: deviceId });
    if (kind === 'audiooutput') update({ audioOutputId: deviceId });
    if (kind === 'videoinput') update({ videoInputId: deviceId });

    // Apply to the live session too. `default` is not a real id — clearing the preference
    // means "let the OS decide", and LiveKit already follows the system default.
    if (room && deviceId) {
      await room.switchActiveDevice(kind, deviceId).catch(() => {
        // Surfaced by the capability note rather than as a toast: the common cause is
        // Firefox lacking setSinkId, which is a permanent fact, not an event.
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Stored on this device only.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="audio">
          <TabsList className="w-full">
            <TabsTrigger value="audio">Audio</TabsTrigger>
            <TabsTrigger value="video">Video</TabsTrigger>
            <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          </TabsList>

          <TabsContent value="audio" className="space-y-5 pt-5">
            <DeviceSelect
              kind="audioinput"
              label="Microphone"
              value={preferences.audioInputId}
              onChange={(id) => void changeDevice('audioinput', id)}
            />

            <div className="space-y-2 rounded-lg border border-border bg-card p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">Test your microphone</span>
                <Button size="sm" variant="secondary" onClick={() => setTesting((value) => !value)}>
                  {testing ? 'Stop test' : 'Start test'}
                </Button>
              </div>
              <MicMeter level={testing ? level : 0} />
              {micError && <p className="text-xs text-destructive">{micError.message}</p>}
              {!micError && (
                <p className="text-xs text-muted-foreground">
                  The test uses a separate stream, so it will not interrupt the call.
                </p>
              )}
            </div>

            <DeviceSelect
              kind="audiooutput"
              label="Speaker"
              value={preferences.audioOutputId}
              onChange={(id) => void changeDevice('audiooutput', id)}
              {...(capabilities.speakerSelection
                ? {}
                : {
                    unsupportedNote: `${capabilities.browserName} cannot choose an output device from a web page. Change it in your system sound settings.`,
                  })}
            />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="master-volume">Master volume</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Math.round(preferences.masterVolume * 100)}%
                </span>
              </div>
              <Slider
                id="master-volume"
                value={[preferences.masterVolume]}
                min={0}
                max={1}
                step={0.05}
                onValueChange={([next]) => update({ masterVolume: next ?? 1 })}
              />
            </div>

            <ToggleRow
              id="push-to-talk"
              label="Push to talk"
              description={`Hold ${preferences.pushToTalkKey === 'Space' ? 'Space' : preferences.pushToTalkKey} to transmit. Your microphone stays muted otherwise.`}
              checked={preferences.pushToTalk}
              onChange={(checked) => update({ pushToTalk: checked })}
            />

            <ToggleRow
              id="noise-suppression"
              label="Noise suppression"
              description="Filters fans, keyboards and background hum. Turn off if it makes your voice sound underwater."
              checked={preferences.noiseSuppression}
              onChange={(checked) => update({ noiseSuppression: checked })}
            />

            <ToggleRow
              id="echo-cancellation"
              label="Echo cancellation"
              description="Stops other people hearing themselves through your speakers. Leave on unless you use headphones and want maximum fidelity."
              checked={preferences.echoCancellation}
              onChange={(checked) => update({ echoCancellation: checked })}
            />
          </TabsContent>

          <TabsContent value="video" className="space-y-5 pt-5">
            <DeviceSelect
              kind="videoinput"
              label="Camera"
              value={preferences.videoInputId}
              onChange={(id) => void changeDevice('videoinput', id)}
            />
            <p className="rounded-lg border border-border bg-card p-3 text-xs leading-relaxed text-muted-foreground">
              Your camera is intentionally kept small and low-bitrate while you are screen sharing,
              so it cannot eat the upload bandwidth your game needs. Pick a screen-share quality in
              the share dialog instead.
            </p>

            <ToggleRow
              id="debug-panel"
              label="Show developer diagnostics"
              description="Live WebRTC statistics. Also toggled with Ctrl/⌘ + Shift + D."
              checked={preferences.debugPanelEnabled}
              onChange={(checked) => update({ debugPanelEnabled: checked })}
            />
          </TabsContent>

          <TabsContent value="shortcuts" className="pt-5">
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {KEYBOARD_SHORTCUTS.map((shortcut) => (
                <li
                  key={shortcut.id}
                  className="flex items-center justify-between gap-4 px-3 py-2.5"
                >
                  <span className="text-sm">{shortcut.action}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {shortcut.keys.map((key) => (
                      <kbd
                        key={key}
                        className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Single-letter shortcuts are ignored while you are typing in a field.
            </p>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-card p-3">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
