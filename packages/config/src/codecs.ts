/**
 * Codec policy.
 *
 * Pure decision logic, no browser APIs — detection lives in
 * apps/web/src/media/codec-detection.ts and feeds its result in here. Keeping the
 * *policy* separate from the *probe* is what makes it unit-testable.
 *
 * The governing rule from the brief: prefer modern codecs, but never break a browser to
 * get them. So we express a preference order and intersect it with what the browser
 * actually reports. If the intersection is empty we return null and let LiveKit/WebRTC
 * negotiate whatever it likes — which is always better than forcing a codec that fails.
 */

export const VIDEO_CODECS = ['av1', 'vp9', 'h264', 'vp8'] as const;
export type VideoCodec = (typeof VIDEO_CODECS)[number];

/**
 * Screen share preference.
 *
 * AV1 first: at 1440p60 of game content it delivers roughly the same perceived quality
 * as VP9 for ~30% fewer bits, which is the difference between "works on a 30 Mbps
 * uplink" and "doesn't". Its weakness — slow software encoding — matters much less than
 * it used to now that Chrome ships SVT-AV1 and recent Intel/AMD/NVIDIA GPUs have
 * hardware AV1 encoders.
 *
 * VP9 second: universally available in Chrome/Firefox/Edge, good screen-content
 * performance, and unlike H.264 it is not limited to 4:2:0 8-bit profiles in practice.
 *
 * H.264 last but always present: it is the only codec Safari reliably encodes, and it is
 * the only one with hardware encode support on literally every machine. It is the
 * compatibility floor, never the aspiration.
 *
 * VP8 is not offered for screen share — it has no meaningful advantage over H.264 here
 * and much worse screen-content efficiency.
 */
export const SCREEN_SHARE_CODEC_PREFERENCE: readonly VideoCodec[] = ['av1', 'vp9', 'h264'];

/**
 * Camera preference.
 *
 * VP9 before AV1 on purpose. Camera tiles are small and low-bitrate, where AV1's
 * compression advantage is marginal, but its encode cost is not — and that CPU is
 * competing with the game the user is actually playing. VP9 is the better trade.
 */
export const CAMERA_CODEC_PREFERENCE: readonly VideoCodec[] = ['vp9', 'h264', 'vp8'];

/** The one codec that is always assumed to work. */
export const FALLBACK_VIDEO_CODEC: VideoCodec = 'h264';

export const AUDIO_CODEC = 'opus' as const;

/**
 * Pick the best codec that the browser can actually encode.
 *
 * @param preference     ordered list of codecs we would like, best first
 * @param supported      codecs the local browser reports it can ENCODE (send)
 * @returns the winning codec, or null when nothing matches (let WebRTC negotiate)
 */
export function chooseVideoCodec(
  preference: readonly VideoCodec[],
  supported: readonly VideoCodec[],
): VideoCodec | null {
  const available = new Set(supported);
  for (const codec of preference) {
    if (available.has(codec)) return codec;
  }
  return null;
}

/**
 * Whether simulcast should be enabled for a track using this codec.
 *
 * Simulcast (sending several independent resolutions at once) is what lets one publisher
 * serve a viewer on fibre and a viewer on hotel wifi simultaneously. But it multiplies
 * encode cost, and for AV1/VP9 the right mechanism is SVC instead — a single scalable
 * stream the SFU can drop layers from, which costs far less CPU for the same result.
 *
 * So: simulcast for H.264/VP8, SVC for AV1/VP9.
 */
export function shouldUseSimulcast(codec: VideoCodec | null): boolean {
  return codec === 'h264' || codec === 'vp8' || codec === null;
}

export function supportsSvc(codec: VideoCodec | null): boolean {
  return codec === 'av1' || codec === 'vp9';
}

/**
 * Scalability mode for SVC-capable codecs.
 *
 * L1T3 = one spatial layer, three temporal layers. Temporal-only is the right choice for
 * screen share: it lets the SFU shed frame rate (60 -> 30 -> 15) for a struggling
 * subscriber while keeping FULL resolution, so text and UI stay readable. Spatial SVC
 * (L3T3) would instead blur the image, which is exactly wrong for game HUDs and text.
 */
export const SCREEN_SHARE_SCALABILITY_MODE = 'L1T3' as const;

/** Camera can afford to shed resolution, so it gets spatial layers too. */
export const CAMERA_SCALABILITY_MODE = 'L3T3' as const;
