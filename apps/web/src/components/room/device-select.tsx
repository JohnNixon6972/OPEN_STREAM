'use client';

import { useEffect, useState } from 'react';
import { Mic, Speaker, Video } from 'lucide-react';
import { listDevices, type DeviceKind, type MediaDeviceOption } from '@/media/devices';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/**
 * Device picker.
 *
 * Re-enumerates on `devicechange` so plugging in a headset mid-session updates the list
 * without a reload — the single most common device complaint in voice apps.
 *
 * `value` is stored as the literal string 'default' rather than null when nothing is
 * chosen, because Radix Select treats an empty string as "no value" and would render the
 * placeholder over a perfectly valid selection.
 */

const ICONS: Record<DeviceKind, typeof Mic> = {
  audioinput: Mic,
  audiooutput: Speaker,
  videoinput: Video,
};

const DEFAULT_VALUE = '__default__';

interface DeviceSelectProps {
  kind: DeviceKind;
  label: string;
  value: string | null;
  onChange: (deviceId: string | null) => void;
  disabled?: boolean;
  /** Shown instead of the picker when the browser cannot support this kind. */
  unsupportedNote?: string;
}

export function DeviceSelect({
  kind,
  label,
  value,
  onChange,
  disabled,
  unsupportedNote,
}: DeviceSelectProps) {
  const [devices, setDevices] = useState<MediaDeviceOption[]>([]);
  const Icon = ICONS[kind];

  useEffect(() => {
    let cancelled = false;

    const refresh = () => {
      void listDevices(kind).then((next) => {
        if (!cancelled) setDevices(next);
      });
    };

    refresh();
    navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener('devicechange', refresh);
    };
  }, [kind]);

  const id = `device-${kind}`;

  if (unsupportedNote) {
    return (
      <div className="space-y-2">
        <Label>{label}</Label>
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
          {unsupportedNote}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value ?? DEFAULT_VALUE}
        onValueChange={(next) => onChange(next === DEFAULT_VALUE ? null : next)}
        disabled={disabled}
      >
        <SelectTrigger id={id}>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <SelectValue placeholder="System default" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT_VALUE}>System default</SelectItem>
          {devices
            .filter((device) => device.deviceId && device.deviceId !== 'default')
            .map((device) => (
              <SelectItem key={device.deviceId} value={device.deviceId}>
                {device.label}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      {devices.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No devices detected yet. Allow access once and the list will fill in.
        </p>
      )}
    </div>
  );
}
