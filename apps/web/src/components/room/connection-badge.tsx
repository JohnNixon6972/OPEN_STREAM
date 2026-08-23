'use client';

import { Loader2, SignalHigh, SignalLow, SignalMedium, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { SampledQuality } from '@/media/adaptive-quality';
import type { RoomStatus } from '@/media/types';

/**
 * Connection quality, expressed the way a person thinks about it.
 *
 * Brief §17: normal users see Excellent / Good / Poor / Reconnecting / Disconnected and
 * nothing else. RTT and packet loss belong in the developer panel — showing them here
 * would invite people to diagnose a call instead of having one.
 */

const QUALITY_MAP: Record<
  SampledQuality,
  { label: string; icon: typeof SignalHigh; className: string }
> = {
  excellent: { label: 'Excellent', icon: SignalHigh, className: 'text-primary' },
  good: { label: 'Good', icon: SignalMedium, className: 'text-primary/80' },
  poor: { label: 'Poor', icon: SignalLow, className: 'text-live' },
  lost: { label: 'Disconnected', icon: WifiOff, className: 'text-destructive' },
  unknown: { label: 'Measuring…', icon: SignalMedium, className: 'text-muted-foreground' },
};

const DETAIL: Record<SampledQuality, string> = {
  excellent: 'Plenty of headroom for high-quality sharing.',
  good: 'Fine for voice and 1080p sharing.',
  poor: 'Quality is being reduced to keep the call stable.',
  lost: 'No media is getting through.',
  unknown: 'Still measuring your connection.',
};

export function ConnectionBadge({
  quality,
  status,
  className,
}: {
  quality: SampledQuality;
  status: RoomStatus;
  className?: string;
}) {
  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-xs text-live', className)}>
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        {status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
      </span>
    );
  }

  if (status === 'disconnected' || status === 'failed') {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-xs text-destructive', className)}>
        <WifiOff className="size-3.5" aria-hidden />
        Disconnected
      </span>
    );
  }

  const entry = QUALITY_MAP[quality];
  const Icon = entry.icon;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn('inline-flex items-center gap-1.5 text-xs', entry.className, className)}
        >
          <Icon className="size-3.5" aria-hidden />
          {entry.label}
        </span>
      </TooltipTrigger>
      <TooltipContent>{DETAIL[quality]}</TooltipContent>
    </Tooltip>
  );
}
