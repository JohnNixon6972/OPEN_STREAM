'use client';

import { KEYBOARD_SHORTCUTS } from '@gameroom/config';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DeviceSelect } from '@/components/room/device-select';
import { usePreferences } from '@/hooks/use-preferences';
import { detectCapabilities } from '@/media/capabilities';
import {
  SCREEN_SHARE_PROFILES,
  SCREEN_SHARE_QUALITY_IDS,
  FRAME_RATE_OPTIONS,
  isFrameRateOption,
  isScreenShareQualityId,
} from '@gameroom/config';

/**
 * Account-level preferences page.
 *
 * Everything here is per-device and lives in localStorage — see lib/preferences.ts for
 * why device ids specifically must not sync across machines.
 */
export function AccountSettings() {
  const { preferences, update } = usePreferences();
  const capabilities = detectCapabilities();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Devices</CardTitle>
          <CardDescription>Used the next time you join a room.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <DeviceSelect
            kind="audioinput"
            label="Microphone"
            value={preferences.audioInputId}
            onChange={(id) => update({ audioInputId: id })}
          />
          <DeviceSelect
            kind="videoinput"
            label="Camera"
            value={preferences.videoInputId}
            onChange={(id) => update({ videoInputId: id })}
          />
          <DeviceSelect
            kind="audiooutput"
            label="Speaker"
            value={preferences.audioOutputId}
            onChange={(id) => update({ audioOutputId: id })}
            {...(capabilities.speakerSelection
              ? {}
              : {
                  unsupportedNote: `${capabilities.browserName} cannot choose an output device from a web page.`,
                })}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Screen sharing defaults</CardTitle>
          <CardDescription>
            Pre-selected in the share dialog. Actual quality still depends on your bandwidth, GPU
            and browser.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="default-quality">Quality</Label>
            <Select
              value={preferences.screenShareQuality}
              onValueChange={(value) => {
                if (isScreenShareQualityId(value)) update({ screenShareQuality: value });
              }}
            >
              <SelectTrigger id="default-quality">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCREEN_SHARE_QUALITY_IDS.map((id) => (
                  <SelectItem key={id} value={id}>
                    {SCREEN_SHARE_PROFILES[id].label} — {SCREEN_SHARE_PROFILES[id].summary}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="default-fps">Frame rate</Label>
            <Select
              value={String(preferences.screenShareFps)}
              onValueChange={(value) => {
                const parsed = Number(value);
                if (isFrameRateOption(parsed)) update({ screenShareFps: parsed });
              }}
            >
              <SelectTrigger id="default-fps">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FRAME_RATE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option} FPS
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audio</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="settings-volume">Master volume</Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {Math.round(preferences.masterVolume * 100)}%
              </span>
            </div>
            <Slider
              id="settings-volume"
              value={[preferences.masterVolume]}
              min={0}
              max={1}
              step={0.05}
              onValueChange={([next]) => update({ masterVolume: next ?? 1 })}
            />
          </div>

          <Row
            id="settings-ptt"
            label="Push to talk"
            description="Your microphone stays muted until you hold the key."
            checked={preferences.pushToTalk}
            onChange={(checked) => update({ pushToTalk: checked })}
          />
          <Row
            id="settings-noise"
            label="Noise suppression"
            description="Filters keyboards, fans and background hum."
            checked={preferences.noiseSuppression}
            onChange={(checked) => update({ noiseSuppression: checked })}
          />
          <Row
            id="settings-echo"
            label="Echo cancellation"
            description="Stops others hearing themselves through your speakers."
            checked={preferences.echoCancellation}
            onChange={(checked) => update({ echoCancellation: checked })}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label htmlFor="settings-theme">Theme</Label>
            <Select
              value={preferences.theme}
              onValueChange={(value) => {
                if (value === 'dark' || value === 'light' || value === 'system') {
                  update({ theme: value });
                }
              }}
            >
              <SelectTrigger id="settings-theme" className="sm:max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dark">Dark</SelectItem>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="system">Match my system</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Keyboard shortcuts</CardTitle>
          <CardDescription>Ignored while you are typing in a field.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {KEYBOARD_SHORTCUTS.map((shortcut) => (
              <li key={shortcut.id} className="flex items-center justify-between gap-4 px-3 py-2.5">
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
        </CardContent>
      </Card>
    </div>
  );
}

function Row({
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
    <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface p-3">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
