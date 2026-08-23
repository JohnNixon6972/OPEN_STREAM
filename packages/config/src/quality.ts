/**
 * Screen-share quality policy.
 *
 * These are TARGETS, not guarantees. Every value here is a hint we hand to
 * getDisplayMedia() and to LiveKit's publish options; the browser, the encoder and the
 * congestion controller decide what actually goes on the wire. Nothing in this file is
 * ever enforced against the user's hardware — see `docs/LIMITATIONS.md`.
 *
 * Bitrates are chosen for *screen content in motion* (a game), not for a slide deck.
 * A 1080p60 game is close to the worst case for a video encoder: full-frame motion,
 * high-frequency detail, and no tolerance for smearing. The numbers below are roughly
 * 2-3x what a video-conferencing product would pick for the same resolution.
 */

export const SCREEN_SHARE_QUALITY_IDS = ['balanced', 'high', 'ultra', 'maximum'] as const;
export type ScreenShareQualityId = (typeof SCREEN_SHARE_QUALITY_IDS)[number];

export const FRAME_RATE_OPTIONS = [30, 60] as const;
export type FrameRateOption = (typeof FRAME_RATE_OPTIONS)[number];

export interface ScreenShareProfile {
  readonly id: ScreenShareQualityId;
  readonly label: string;
  /** One-line summary shown in the quality picker. */
  readonly summary: string;
  /** Longer explanation of what this costs the user. */
  readonly detail: string;
  readonly width: number;
  readonly height: number;
  readonly defaultFps: FrameRateOption;
  /** Steady-state bitrate we ask the encoder to aim for, at `defaultFps`. */
  readonly targetBitrateBps: number;
  /** Hard ceiling handed to LiveKit. The encoder will not exceed this. */
  readonly maxBitrateBps: number;
  /** Advertised range, purely for the UI. */
  readonly advertisedRange: string;
  /** Approximate sustained upload required, in Mbps, for the UI's bandwidth warning. */
  readonly requiredUploadMbps: number;
  /** Index into DEGRADATION_LADDER this profile starts at. */
  readonly startRung: number;
}

const MBPS = 1_000_000;

export const SCREEN_SHARE_PROFILES: Record<ScreenShareQualityId, ScreenShareProfile> = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    summary: '1080p · 60 FPS',
    detail:
      'Sharp and smooth on almost any modern machine. The safe default — leaves headroom for voice and for other people in the room.',
    width: 1920,
    height: 1080,
    defaultFps: 60,
    targetBitrateBps: 10 * MBPS,
    maxBitrateBps: 12 * MBPS,
    advertisedRange: '8-12 Mbps',
    requiredUploadMbps: 15,
    startRung: 2,
  },
  high: {
    id: 'high',
    label: 'High',
    summary: '1080p · 60 FPS · higher bitrate',
    detail:
      'Same resolution as Balanced but roughly twice the bitrate. Worth it for fast-motion games where Balanced shows blocking in explosions or foliage.',
    width: 1920,
    height: 1080,
    defaultFps: 60,
    targetBitrateBps: 17 * MBPS,
    maxBitrateBps: 20 * MBPS,
    advertisedRange: '15-20 Mbps',
    requiredUploadMbps: 25,
    startRung: 2,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    summary: '1440p · 60 FPS',
    detail:
      'Native-looking text and UI on a 1440p monitor. Needs a strong upload and a GPU encoder — check the debug panel if your frame rate drops.',
    width: 2560,
    height: 1440,
    defaultFps: 60,
    targetBitrateBps: 25 * MBPS,
    maxBitrateBps: 30 * MBPS,
    advertisedRange: '20-30 Mbps',
    requiredUploadMbps: 35,
    startRung: 1,
  },
  maximum: {
    id: 'maximum',
    label: 'Maximum',
    summary: 'Up to 4K · 60 FPS',
    detail:
      'Experimental. Very few browser/GPU combinations sustain 4K60 encoding, and most home connections cannot upload it. Expect the system to fall back to 1440p or 1080p.',
    width: 3840,
    height: 2160,
    defaultFps: 60,
    targetBitrateBps: 40 * MBPS,
    maxBitrateBps: 50 * MBPS,
    advertisedRange: '35-50 Mbps',
    requiredUploadMbps: 60,
    startRung: 0,
  },
};

export const DEFAULT_SCREEN_SHARE_QUALITY: ScreenShareQualityId = 'high';
export const DEFAULT_SCREEN_SHARE_FPS: FrameRateOption = 60;

/**
 * The degradation ladder.
 *
 * When the network deteriorates we walk DOWN this list one rung at a time rather than
 * letting the congestion controller collapse the whole stream. Ordering matters:
 * we give up resolution before frame rate at the top (1440p60 -> 1080p60), because a
 * game at 60 FPS and lower resolution reads far better than a sharp 30 FPS slideshow.
 * Only once we are at 1080p do we trade frame rate away.
 */
export interface QualityRung {
  readonly width: number;
  readonly height: number;
  readonly fps: FrameRateOption;
  readonly maxBitrateBps: number;
  readonly label: string;
}

export const DEGRADATION_LADDER: readonly QualityRung[] = [
  { width: 3840, height: 2160, fps: 60, maxBitrateBps: 50 * MBPS, label: '2160p60' },
  { width: 2560, height: 1440, fps: 60, maxBitrateBps: 30 * MBPS, label: '1440p60' },
  { width: 1920, height: 1080, fps: 60, maxBitrateBps: 20 * MBPS, label: '1080p60' },
  { width: 1920, height: 1080, fps: 30, maxBitrateBps: 10 * MBPS, label: '1080p30' },
  { width: 1280, height: 720, fps: 30, maxBitrateBps: 5 * MBPS, label: '720p30' },
  { width: 960, height: 540, fps: 30, maxBitrateBps: 2 * MBPS, label: '540p30' },
] as const;

/** Lowest rung we will ever drop to. Below this, sharing is worse than not sharing. */
export const LADDER_FLOOR = DEGRADATION_LADDER.length - 1;

/**
 * Hysteresis parameters for the adaptive controller.
 *
 * The asymmetry is deliberate and is the whole point: we react to trouble quickly
 * (a few seconds of loss and we step down) but recover slowly (half a minute of clean
 * network before we step up). Symmetric thresholds produce visible oscillation, which
 * users perceive as far worse than simply sitting one rung lower.
 */
export const ADAPTATION = {
  /** How often the controller samples connection stats. */
  sampleIntervalMs: 2_000,
  /** Sustained bad-quality time before stepping down one rung. */
  degradeAfterMs: 6_000,
  /** Sustained good-quality time before stepping up one rung. */
  upgradeAfterMs: 30_000,
  /** No further change of any kind within this window after a change. */
  cooldownMs: 12_000,
  /** Packet loss fraction (0-1) that counts as "bad" on its own. */
  packetLossDegradeThreshold: 0.05,
  /** Packet loss fraction below which the link counts as "clean". */
  packetLossRecoverThreshold: 0.01,
  /** Round-trip time (ms) above which the link counts as congested. */
  rttDegradeThresholdMs: 300,
  /** Round-trip time (ms) below which the link counts as healthy. */
  rttRecoverThresholdMs: 150,
} as const;

/**
 * Bitrate scales roughly linearly with frame rate, but not quite: halving frame rate
 * saves less than half the bits because each remaining frame carries more change.
 * 0.65 is the usual empirical figure for screen content.
 */
export const FPS_BITRATE_SCALE = 0.65;

export function bitrateForFps(baseBitrateBps: number, fps: FrameRateOption): number {
  return fps === 60 ? baseBitrateBps : Math.round(baseBitrateBps * FPS_BITRATE_SCALE);
}

export function getScreenShareProfile(id: ScreenShareQualityId): ScreenShareProfile {
  return SCREEN_SHARE_PROFILES[id];
}

export function isScreenShareQualityId(value: unknown): value is ScreenShareQualityId {
  return (
    typeof value === 'string' && (SCREEN_SHARE_QUALITY_IDS as readonly string[]).includes(value)
  );
}

export function isFrameRateOption(value: unknown): value is FrameRateOption {
  return value === 30 || value === 60;
}

/** Clamp a ladder index into range. */
export function clampRung(index: number): number {
  if (!Number.isFinite(index)) return LADDER_FLOOR;
  return Math.min(LADDER_FLOOR, Math.max(0, Math.trunc(index)));
}

export function rungAt(index: number): QualityRung {
  // Non-null assertion is safe: clampRung guarantees an in-range index and the ladder
  // is a non-empty readonly tuple.
  return DEGRADATION_LADDER[clampRung(index)]!;
}

/**
 * Camera profile.
 *
 * Camera is deliberately modest. Section 11 of the product brief is explicit: when
 * someone is sharing a game, their webcam must not eat the upload budget that the game
 * needs. 640x360 at 24 FPS costs ~400 kbps — about 2% of an Ultra screen share — and a
 * webcam tile is rendered at ~180px wide anyway.
 */
export const CAMERA_PROFILE = {
  width: 1280,
  height: 720,
  fps: 24,
  /** Used when the local participant is NOT screen sharing. */
  maxBitrateBps: 1_200_000,
  /** Used when the local participant IS screen sharing — see note above. */
  sharingMaxBitrateBps: 400_000,
  /** Resolution ceiling applied while screen sharing. */
  sharingWidth: 640,
  sharingHeight: 360,
} as const;

/** Opus is the only sane choice for interactive voice; every browser supports it. */
export const AUDIO_PROFILE = {
  /** Voice. 32 kbps mono Opus is transparent for speech and cheap. */
  microphoneBitrateBps: 32_000,
  /** Screen-share/system audio is music-like, so it gets stereo and real bitrate. */
  screenShareAudioBitrateBps: 128_000,
} as const;
