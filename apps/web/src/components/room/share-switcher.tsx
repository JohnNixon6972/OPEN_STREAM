'use client';

import { MonitorPlay, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ScreenShareView } from '@/media/types';

/**
 * Thumbnail strip for switching between simultaneous screen shares (brief §16).
 *
 * Deliberately shows a LABEL, not a live video preview. Rendering a second copy of a
 * 1440p60 stream just to fill a 160px thumbnail would double the bandwidth cost of the
 * feature that is supposed to save it — the whole point of the subscription policy in
 * room-context is that unwatched shares are cheap.
 */
export function ShareSwitcher({
  shares,
  featuredId,
  onSelect,
  className,
}: {
  shares: ScreenShareView[];
  featuredId: string | null;
  onSelect: (id: string) => void;
  className?: string;
}) {
  if (shares.length < 2) return null;

  return (
    <div className={cn('scrollbar-slim flex items-center gap-2 overflow-x-auto pb-1', className)}>
      <span className="shrink-0 text-xs font-medium tracking-wider text-muted-foreground uppercase">
        Watching
      </span>
      {shares.map((share) => {
        const isActive = share.id === featuredId;
        return (
          <button
            key={share.id}
            type="button"
            onClick={() => onSelect(share.id)}
            aria-pressed={isActive}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
              isActive
                ? 'border-primary/60 bg-primary/10 text-foreground'
                : 'border-border bg-card text-muted-foreground hover:bg-surface-raised hover:text-foreground',
            )}
          >
            <MonitorPlay className={cn('size-4', isActive && 'text-primary')} aria-hidden />
            <span className="max-w-32 truncate font-medium">
              {share.isLocal ? 'Your screen' : share.participantName}
            </span>
            {share.hasAudio && (
              <Volume2 className="size-3.5 shrink-0 opacity-70" aria-label="With audio" />
            )}
          </button>
        );
      })}
    </div>
  );
}
