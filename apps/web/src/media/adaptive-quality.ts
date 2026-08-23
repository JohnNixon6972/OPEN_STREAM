import { ADAPTATION, LADDER_FLOOR, clampRung, rungAt, type QualityRung } from '@gameroom/config';

/**
 * Network-aware quality adaptation.
 *
 * WebRTC already has a congestion controller, so why add this? Because the browser's
 * controller optimises for "keep the stream alive", and its failure mode at high bitrate
 * is to smear the whole image rather than to make a structured choice. For a 1440p60 game
 * we want a specific, legible sequence — 1440p60 → 1080p60 → 1080p30 → 720p30 — where
 * resolution is surrendered before frame rate at the top, and frame rate only once we
 * reach 1080p.
 *
 * The controller is a PURE state machine: it takes samples and returns decisions, with
 * time injected via the sample timestamp. No timers, no WebRTC objects, no DOM. That is
 * what makes the hysteresis behaviour genuinely testable rather than something you hope
 * works in the field.
 *
 * HYSTERESIS. Three separate mechanisms stop the oscillation the brief warns about:
 *   1. Asymmetric dwell times — 6s of trouble to step down, 30s of calm to step up.
 *   2. A cooldown after ANY change, so a step cannot immediately trigger its own reversal.
 *   3. Separate degrade/recover thresholds (5% vs 1% loss, 300ms vs 150ms RTT), leaving a
 *      dead band where neither timer accumulates.
 */

export type SampledQuality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

export interface QualitySample {
  /** Milliseconds, monotonic-ish. Injected rather than read from Date.now() for testing. */
  timestampMs: number;
  connectionQuality: SampledQuality;
  /** Fraction of packets lost since the previous sample, 0-1. */
  packetLossRatio: number;
  roundTripTimeMs: number;
  /**
   * Why the encoder is holding back, from RTCOutboundRtpStreamStats. 'cpu' means the
   * machine cannot encode this fast — dropping bitrate will not help, but dropping
   * resolution/frame rate will, so it is treated as a reason to step down.
   */
  qualityLimitationReason?: string | undefined;
}

export type AdaptationDirection = 'up' | 'down' | 'hold';

export interface AdaptationDecision {
  rung: number;
  target: QualityRung;
  changed: boolean;
  direction: AdaptationDirection;
  reason: string;
}

export type LinkHealth = 'good' | 'neutral' | 'bad';

/**
 * Classify a single sample. Exported because it is the piece most worth testing in
 * isolation, and because the debug panel shows the classification directly.
 */
export function classifySample(sample: QualitySample): LinkHealth {
  const { packetLossRatio, roundTripTimeMs, connectionQuality, qualityLimitationReason } = sample;

  if (connectionQuality === 'lost' || connectionQuality === 'poor') return 'bad';
  if (packetLossRatio >= ADAPTATION.packetLossDegradeThreshold) return 'bad';
  if (roundTripTimeMs >= ADAPTATION.rttDegradeThresholdMs) return 'bad';
  // The encoder, not the link, is the bottleneck. Stepping down the ladder reduces the
  // pixels-per-second it has to chew through, which is the only thing that helps.
  if (qualityLimitationReason === 'cpu') return 'bad';

  const cleanLoss = packetLossRatio <= ADAPTATION.packetLossRecoverThreshold;
  const cleanRtt = roundTripTimeMs <= ADAPTATION.rttRecoverThresholdMs;
  if (connectionQuality === 'excellent' && cleanLoss && cleanRtt) return 'good';

  // Everything else sits in the dead band: not bad enough to step down, not clean enough
  // to step up. Both timers stall here, which is the point.
  return 'neutral';
}

export interface AdaptiveQualityOptions {
  degradeAfterMs?: number;
  upgradeAfterMs?: number;
  cooldownMs?: number;
}

export class AdaptiveQualityController {
  /** Best rung we are allowed to reach — the quality the user actually asked for. */
  private ceiling: number;
  private rung: number;
  private badSinceMs: number | null = null;
  private goodSinceMs: number | null = null;
  private lastChangeMs = Number.NEGATIVE_INFINITY;

  private readonly degradeAfterMs: number;
  private readonly upgradeAfterMs: number;
  private readonly cooldownMs: number;

  constructor(ceilingRung: number, options: AdaptiveQualityOptions = {}) {
    this.ceiling = clampRung(ceilingRung);
    this.rung = this.ceiling;
    this.degradeAfterMs = options.degradeAfterMs ?? ADAPTATION.degradeAfterMs;
    this.upgradeAfterMs = options.upgradeAfterMs ?? ADAPTATION.upgradeAfterMs;
    this.cooldownMs = options.cooldownMs ?? ADAPTATION.cooldownMs;
  }

  get currentRung(): number {
    return this.rung;
  }

  get currentTarget(): QualityRung {
    return rungAt(this.rung);
  }

  get ceilingRung(): number {
    return this.ceiling;
  }

  /**
   * Change the quality the user is asking for (they picked a new preset mid-call).
   * Jumps straight there — an explicit user choice should not have to wait out hysteresis.
   */
  setCeiling(ceilingRung: number, atMs: number): AdaptationDecision {
    this.ceiling = clampRung(ceilingRung);
    this.rung = this.ceiling;
    this.badSinceMs = null;
    this.goodSinceMs = null;
    this.lastChangeMs = atMs;
    return {
      rung: this.rung,
      target: rungAt(this.rung),
      changed: true,
      direction: 'hold',
      reason: 'Quality preset changed',
    };
  }

  private hold(reason: string): AdaptationDecision {
    return {
      rung: this.rung,
      target: rungAt(this.rung),
      changed: false,
      direction: 'hold',
      reason,
    };
  }

  observe(sample: QualitySample): AdaptationDecision {
    const health = classifySample(sample);
    const now = sample.timestampMs;

    // Track how long we have been continuously bad / continuously good. A single sample
    // of the opposite kind resets the corresponding timer — we react to sustained
    // conditions, never to one noisy measurement.
    if (health === 'bad') {
      this.badSinceMs ??= now;
      this.goodSinceMs = null;
    } else if (health === 'good') {
      this.goodSinceMs ??= now;
      this.badSinceMs = null;
    } else {
      this.badSinceMs = null;
      this.goodSinceMs = null;
    }

    if (now - this.lastChangeMs < this.cooldownMs) {
      return this.hold('Cooling down after a recent change');
    }

    if (this.badSinceMs !== null && now - this.badSinceMs >= this.degradeAfterMs) {
      if (this.rung >= LADDER_FLOOR) {
        return this.hold('Already at the lowest quality');
      }
      this.rung += 1;
      this.lastChangeMs = now;
      this.badSinceMs = null;
      return {
        rung: this.rung,
        target: rungAt(this.rung),
        changed: true,
        direction: 'down',
        reason: describeDegradeReason(sample),
      };
    }

    if (this.goodSinceMs !== null && now - this.goodSinceMs >= this.upgradeAfterMs) {
      if (this.rung <= this.ceiling) {
        return this.hold('Already at the requested quality');
      }
      this.rung -= 1;
      this.lastChangeMs = now;
      this.goodSinceMs = null;
      return {
        rung: this.rung,
        target: rungAt(this.rung),
        changed: true,
        direction: 'up',
        reason: 'Network recovered',
      };
    }

    return this.hold(health === 'bad' ? 'Network struggling' : 'Stable');
  }
}

function describeDegradeReason(sample: QualitySample): string {
  if (sample.qualityLimitationReason === 'cpu') return 'Encoder cannot keep up (CPU/GPU limited)';
  if (sample.packetLossRatio >= ADAPTATION.packetLossDegradeThreshold) {
    return `Packet loss ${(sample.packetLossRatio * 100).toFixed(1)}%`;
  }
  if (sample.roundTripTimeMs >= ADAPTATION.rttDegradeThresholdMs) {
    return `High latency (${Math.round(sample.roundTripTimeMs)} ms)`;
  }
  return 'Poor connection';
}
