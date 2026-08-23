import {
  CAMERA_CODEC_PREFERENCE,
  SCREEN_SHARE_CODEC_PREFERENCE,
  chooseVideoCodec,
  type VideoCodec as PolicyCodec,
} from '@gameroom/config';
import type { VideoCodec as LiveKitCodec } from 'livekit-client';

/**
 * Codec probing.
 *
 * We ask the browser what it can ENCODE (RTCRtpSender), not what it can decode. A machine
 * that can play AV1 but not encode it must not publish AV1 — the decision belongs to the
 * publisher, and getting this backwards produces a stream nobody can receive.
 *
 * `getCapabilities` returns null in a few older engines; we treat that as "assume nothing
 * beyond H.264", which is the universally safe floor.
 */

let cachedCodecs: PolicyCodec[] | null = null;

const MIME_TO_CODEC: Record<string, PolicyCodec> = {
  'video/av1': 'av1',
  'video/vp9': 'vp9',
  'video/vp8': 'vp8',
  'video/h264': 'h264',
};

export function detectSupportedVideoCodecs(): PolicyCodec[] {
  if (cachedCodecs) return cachedCodecs;

  if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') {
    cachedCodecs = ['h264'];
    return cachedCodecs;
  }

  const capabilities = RTCRtpSender.getCapabilities('video');
  if (!capabilities) {
    cachedCodecs = ['h264'];
    return cachedCodecs;
  }

  const found = new Set<PolicyCodec>();
  for (const codec of capabilities.codecs) {
    const mapped = MIME_TO_CODEC[codec.mimeType.toLowerCase()];
    if (mapped) found.add(mapped);
  }

  // Never return an empty list: H.264 is a hard requirement of the WebRTC spec, so if the
  // probe found nothing the probe is wrong, not the browser.
  cachedCodecs = found.size > 0 ? [...found] : ['h264'];
  return cachedCodecs;
}

/**
 * The codec to publish a screen share with, or undefined to let LiveKit negotiate.
 * LiveKit's VideoCodec union is a superset of ours (it also has h265), so the cast is
 * narrowing and safe.
 */
export function preferredScreenShareCodec(): LiveKitCodec | undefined {
  const chosen = chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, detectSupportedVideoCodecs());
  return chosen ?? undefined;
}

export function preferredCameraCodec(): LiveKitCodec | undefined {
  const chosen = chooseVideoCodec(CAMERA_CODEC_PREFERENCE, detectSupportedVideoCodecs());
  return chosen ?? undefined;
}

/**
 * Narrow LiveKit's codec union to our policy union.
 *
 * LiveKit's `VideoCodec` also includes 'h265', which we never select and whose browser
 * support is not something the policy layer reasons about. Anything unknown maps to null,
 * which every policy function reads as "let WebRTC decide".
 */
export function toPolicyCodec(codec: LiveKitCodec | undefined): PolicyCodec | null {
  switch (codec) {
    case 'av1':
    case 'vp9':
    case 'vp8':
    case 'h264':
      return codec;
    default:
      return null;
  }
}

/** Test seam — clears the memoised probe. */
export function resetCodecCache(): void {
  cachedCodecs = null;
}
