'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { formatBitrate, formatMs, formatPercent, formatResolution } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useRoomState } from '@/media/room-context';
import type { MediaStatsSnapshot } from '@/media/stats';

/**
 * Developer diagnostics (brief §18). Toggled with Ctrl/Cmd+Shift+D.
 *
 * Everything here is read from real RTCPeerConnection statistics, not from what we asked
 * for. That distinction is the entire value of the panel: `qualityLimitationReason` says
 * whether the bottleneck is bandwidth or the CPU, and the encoder's ACTUAL frameWidth
 * next to the requested profile is how you find out that a browser quietly capped your
 * 1440p request at 1080p.
 *
 * Polls at 1 Hz while open and not at all while closed — getStats() walks the whole peer
 * connection and is not something to run permanently.
 */
export function DebugPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { collectDebugStats, status, adaptive, screenShares, maxParticipants } = useRoomState();
  const [snapshot, setSnapshot] = useState<MediaStatsSnapshot | null>(null);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    const poll = () => {
      void collectDebugStats().then((next) => {
        if (!cancelled && next) setSnapshot(next);
      });
    };

    poll();
    const interval = window.setInterval(poll, 1_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [open, collectDebugStats]);

  if (!open) return null;

  return (
    <aside
      className="pointer-events-auto absolute top-3 right-3 z-30 flex max-h-[calc(100%-1.5rem)] w-[22rem] flex-col overflow-hidden rounded-xl border border-border bg-popover/95 shadow-2xl backdrop-blur-md"
      aria-label="Developer diagnostics"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
        <span className="font-mono text-xs font-medium tracking-wider text-muted-foreground uppercase">
          Diagnostics
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={onClose}
          aria-label="Close diagnostics"
        >
          <X className="size-3.5" />
        </Button>
      </header>

      <div className="scrollbar-slim flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed">
        <Section title="Session">
          <Row label="Connection" value={status} />
          <Row label="LiveKit state" value={snapshot?.connectionState ?? '—'} />
          <Row label="Quality" value={snapshot?.connectionQuality ?? '—'} />
          <Row
            label="Participants"
            value={`${snapshot?.participantCount ?? 0} / ${maxParticipants}`}
          />
          <Row label="Screen shares" value={String(screenShares.length)} />
        </Section>

        <Section title="Adaptive controller">
          <Row label="Target" value={adaptive.label} />
          <Row label="Rung" value={String(adaptive.rung)} />
          <Row label="Last move" value={adaptive.lastDirection} />
          <Row label="Reason" value={adaptive.reason} wrap />
        </Section>

        <Section title="Outbound totals">
          <Row label="Bitrate" value={formatBitrate(snapshot?.totalOutboundBitrateBps ?? 0)} />
          <Row
            label="Packet loss"
            value={formatPercent(snapshot?.outboundPacketLossRatio ?? 0, 2)}
          />
          <Row label="RTT" value={formatMs(snapshot?.outboundRoundTripTimeMs ?? 0)} />
          <Row label="Limited by" value={snapshot?.screenShareLimitationReason ?? 'none'} />
        </Section>

        <Section title={`Published — ${snapshot?.published.length ?? 0}`}>
          {snapshot?.published.length ? (
            snapshot.published.map((track, index) => (
              <div key={`${track.source}-${index}`} className="mb-2 border-l border-border pl-2">
                <Row label="Source" value={track.source} />
                <Row label="Codec" value={track.codec ?? '—'} />
                {track.width > 0 && (
                  <>
                    <Row label="Resolution" value={formatResolution(track.width, track.height)} />
                    <Row label="FPS" value={String(track.fps)} />
                  </>
                )}
                <Row label="Bitrate" value={formatBitrate(track.bitrateBps)} />
                <Row label="Target" value={formatBitrate(track.targetBitrateBps)} />
                <Row label="Loss" value={formatPercent(track.packetLossRatio, 2)} />
                <Row label="RTT" value={formatMs(track.roundTripTimeMs)} />
                <Row label="Jitter" value={formatMs(track.jitterMs)} />
                {track.qualityLimitationReason && track.qualityLimitationReason !== 'none' && (
                  <Row label="Limited" value={track.qualityLimitationReason} />
                )}
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">Nothing published</p>
          )}
        </Section>

        <Section title={`Subscribed — ${snapshot?.subscribed.length ?? 0}`}>
          {snapshot?.subscribed.length ? (
            snapshot.subscribed.map((track, index) => (
              <div
                key={`${track.participant}-${index}`}
                className="mb-2 border-l border-border pl-2"
              >
                <Row label="From" value={track.participant} />
                <Row label="Source" value={track.source} />
                <Row label="Codec" value={track.codec ?? '—'} />
                <Row label="Resolution" value={formatResolution(track.width, track.height)} />
                <Row label="Bitrate" value={formatBitrate(track.bitrateBps)} />
                <Row label="Dropped" value={String(track.framesDropped)} />
                <Row label="Jitter" value={formatMs(track.jitterMs)} />
                <Row label="Decoder" value={track.decoderImplementation ?? '—'} wrap />
              </div>
            ))
          ) : (
            <p className="text-muted-foreground">No video subscriptions</p>
          )}
        </Section>
      </div>

      <footer className="shrink-0 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        Ctrl/⌘ + Shift + D to toggle
      </footer>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 last:mb-0">
      <h3 className="mb-1 text-[10px] font-semibold tracking-wider text-primary uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, value, wrap = false }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn('text-right tabular-nums', wrap ? 'break-all' : 'truncate')}>
        {value}
      </span>
    </div>
  );
}
