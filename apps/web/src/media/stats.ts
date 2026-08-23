import {
  ConnectionQuality,
  Track,
  type LocalVideoTrack,
  type LocalAudioTrack,
  type RemoteVideoTrack,
  type Room,
  type VideoSenderStats,
  type VideoReceiverStats,
  type AudioSenderStats,
} from 'livekit-client';
import type { SampledQuality } from './adaptive-quality';

/**
 * WebRTC statistics collection.
 *
 * Feeds two consumers with very different needs:
 *   * the adaptive controller, which needs three numbers (loss, RTT, limitation reason)
 *   * the developer panel, which wants everything
 *
 * Both are served from one poll so we are not running two stats loops. getStats() is not
 * free — it walks the whole PeerConnection — so this runs on a 2s interval, matching
 * LiveKit's own monitor frequency, and never faster.
 */

export interface PublishedTrackStats {
  source: string;
  codec: string | undefined;
  width: number;
  height: number;
  fps: number;
  bitrateBps: number;
  targetBitrateBps: number;
  packetsLost: number;
  packetLossRatio: number;
  roundTripTimeMs: number;
  jitterMs: number;
  qualityLimitationReason: string | undefined;
  encoderImplementation?: string | undefined;
}

export interface SubscribedTrackStats {
  participant: string;
  source: string;
  codec: string | undefined;
  width: number;
  height: number;
  fps: number;
  bitrateBps: number;
  packetsLost: number;
  framesDropped: number;
  jitterMs: number;
  decoderImplementation: string | undefined;
}

export interface MediaStatsSnapshot {
  timestampMs: number;
  connectionState: string;
  connectionQuality: SampledQuality;
  participantCount: number;
  published: PublishedTrackStats[];
  subscribed: SubscribedTrackStats[];
  /** Aggregate figures the adaptive controller consumes. */
  outboundPacketLossRatio: number;
  outboundRoundTripTimeMs: number;
  screenShareLimitationReason: string | undefined;
  totalOutboundBitrateBps: number;
  totalInboundBitrateBps: number;
}

/**
 * Bitrate from two cumulative samples.
 *
 * livekit-client computes this internally but does not export the helper, so we do the
 * arithmetic ourselves rather than importing from a deep path that could move between
 * minor versions. Byte counters are cumulative gauges; bitrate is their derivative.
 */
function computeBitrate<T extends { timestamp: number }>(
  current: T & { bytesSent?: number; bytesReceived?: number },
  previous?: (T & { bytesSent?: number; bytesReceived?: number }) | undefined,
): number {
  if (!previous) return 0;
  const bytesNow = current.bytesSent ?? current.bytesReceived ?? 0;
  const bytesBefore = previous.bytesSent ?? previous.bytesReceived ?? 0;
  const elapsedSeconds = (current.timestamp - previous.timestamp) / 1000;
  if (elapsedSeconds <= 0) return 0;
  // A counter reset (track republished) would produce a negative rate; clamp to zero.
  return Math.max(0, ((bytesNow - bytesBefore) * 8) / elapsedSeconds);
}

/** Previous raw samples, needed because bitrate is a delta not a gauge. */
export interface StatsCursor {
  senders: Map<string, VideoSenderStats | AudioSenderStats>;
  receivers: Map<string, VideoReceiverStats>;
  /** Cumulative counters from the previous poll, for computing per-interval loss. */
  packetsSent: number;
  packetsLost: number;
}

export function createStatsCursor(): StatsCursor {
  return { senders: new Map(), receivers: new Map(), packetsSent: 0, packetsLost: 0 };
}

function mapQuality(quality: ConnectionQuality): SampledQuality {
  switch (quality) {
    case ConnectionQuality.Excellent:
      return 'excellent';
    case ConnectionQuality.Good:
      return 'good';
    case ConnectionQuality.Poor:
      return 'poor';
    case ConnectionQuality.Lost:
      return 'lost';
    default:
      return 'unknown';
  }
}

/** Pick the highest-quality simulcast layer's stats — that is what the user perceives. */
function primaryLayer(layers: VideoSenderStats[]): VideoSenderStats | undefined {
  if (layers.length === 0) return undefined;
  return layers.reduce((best, layer) =>
    layer.frameWidth * layer.frameHeight > best.frameWidth * best.frameHeight ? layer : best,
  );
}

export async function collectStats(room: Room, cursor: StatsCursor): Promise<MediaStatsSnapshot> {
  const now = Date.now();
  const published: PublishedTrackStats[] = [];
  const subscribed: SubscribedTrackStats[] = [];

  let packetsSentTotal = 0;
  let packetsLostTotal = 0;
  let screenShareLimitationReason: string | undefined;
  let rttMs = 0;
  let rttSamples = 0;
  let totalOutboundBitrate = 0;
  let totalInboundBitrate = 0;

  for (const publication of room.localParticipant.trackPublications.values()) {
    const track = publication.track;
    if (!track) continue;

    const key = `${publication.trackSid}`;

    if (track.kind === Track.Kind.Video) {
      const layers = await (track as LocalVideoTrack).getSenderStats();
      const layer = primaryLayer(layers);
      if (!layer) continue;

      const previous = cursor.senders.get(key);
      const bitrate = computeBitrate(layer, previous as VideoSenderStats | undefined);
      cursor.senders.set(key, layer);
      totalOutboundBitrate += bitrate;

      packetsSentTotal += layer.packetsSent ?? 0;
      packetsLostTotal += layer.packetsLost ?? 0;
      if (layer.roundTripTime !== undefined) {
        rttMs += layer.roundTripTime * 1000;
        rttSamples += 1;
      }

      if (publication.source === Track.Source.ScreenShare) {
        screenShareLimitationReason = layer.qualityLimitationReason;
      }

      published.push({
        source: publication.source,
        codec: publication.mimeType?.split('/')[1]?.toLowerCase(),
        width: layer.frameWidth,
        height: layer.frameHeight,
        fps: Math.round(layer.framesPerSecond ?? 0),
        bitrateBps: bitrate,
        targetBitrateBps: layer.targetBitrate ?? 0,
        packetsLost: layer.packetsLost ?? 0,
        packetLossRatio: ratio(layer.packetsLost, layer.packetsSent),
        roundTripTimeMs: (layer.roundTripTime ?? 0) * 1000,
        jitterMs: (layer.jitter ?? 0) * 1000,
        qualityLimitationReason: layer.qualityLimitationReason,
      });
    } else if (track.kind === Track.Kind.Audio) {
      const stats = await (track as LocalAudioTrack).getSenderStats();
      if (!stats) continue;
      const previous = cursor.senders.get(key);
      const bitrate = computeBitrate(stats, previous as AudioSenderStats | undefined);
      cursor.senders.set(key, stats);
      totalOutboundBitrate += bitrate;

      packetsSentTotal += stats.packetsSent ?? 0;
      packetsLostTotal += stats.packetsLost ?? 0;

      published.push({
        source: publication.source,
        codec: publication.mimeType?.split('/')[1]?.toLowerCase(),
        width: 0,
        height: 0,
        fps: 0,
        bitrateBps: bitrate,
        targetBitrateBps: 0,
        packetsLost: stats.packetsLost ?? 0,
        packetLossRatio: ratio(stats.packetsLost, stats.packetsSent),
        roundTripTimeMs: (stats.roundTripTime ?? 0) * 1000,
        jitterMs: (stats.jitter ?? 0) * 1000,
        qualityLimitationReason: undefined,
      });
    }
  }

  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      const track = publication.track;
      if (!track || track.kind !== Track.Kind.Video) continue;

      const stats = await (track as RemoteVideoTrack).getReceiverStats();
      if (!stats) continue;

      const key = `${participant.identity}:${publication.trackSid}`;
      const previous = cursor.receivers.get(key);
      const bitrate = computeBitrate(stats, previous);
      cursor.receivers.set(key, stats);
      totalInboundBitrate += bitrate;

      subscribed.push({
        participant: participant.name || participant.identity,
        source: publication.source,
        codec: stats.mimeType?.split('/')[1]?.toLowerCase(),
        width: stats.frameWidth ?? 0,
        height: stats.frameHeight ?? 0,
        fps: 0,
        bitrateBps: bitrate,
        packetsLost: stats.packetsLost ?? 0,
        framesDropped: stats.framesDropped ?? 0,
        jitterMs: (stats.jitter ?? 0) * 1000,
        decoderImplementation: stats.decoderImplementation,
      });
    }
  }

  // Loss over THIS interval, not since the call started. A call that lost 5% for ten
  // seconds an hour ago must not still read as degraded.
  const deltaSent = Math.max(0, packetsSentTotal - cursor.packetsSent);
  const deltaLost = Math.max(0, packetsLostTotal - cursor.packetsLost);
  cursor.packetsSent = packetsSentTotal;
  cursor.packetsLost = packetsLostTotal;

  return {
    timestampMs: now,
    connectionState: room.state,
    connectionQuality: mapQuality(room.localParticipant.connectionQuality),
    participantCount: room.remoteParticipants.size + 1,
    published,
    subscribed,
    outboundPacketLossRatio: deltaSent > 0 ? deltaLost / (deltaSent + deltaLost) : 0,
    outboundRoundTripTimeMs: rttSamples > 0 ? rttMs / rttSamples : 0,
    screenShareLimitationReason,
    totalOutboundBitrateBps: totalOutboundBitrate,
    totalInboundBitrateBps: totalInboundBitrate,
  };
}

function ratio(lost: number | undefined, sent: number | undefined): number {
  const l = lost ?? 0;
  const s = sent ?? 0;
  if (s + l === 0) return 0;
  return l / (s + l);
}
