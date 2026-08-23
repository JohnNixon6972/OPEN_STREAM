import { rungAt } from '@gameroom/config';
import type { LocalVideoTrack } from 'livekit-client';
import { constraintsForRung } from './screen-share';

/**
 * Applying a ladder rung to a live screen-share track.
 *
 * Two levers, applied together, because neither alone is sufficient:
 *
 *  1. `applyConstraints` on the capture track — asks the BROWSER to hand us fewer pixels
 *     per second. This is what actually reduces encoder load, which matters when the
 *     bottleneck is CPU rather than bandwidth. Crucially it does NOT re-prompt the user:
 *     a display-capture track can be reconstrained in place, unlike restarting it.
 *
 *  2. `RTCRtpSender.setParameters` — lowers the encoder's bitrate ceiling. Without this,
 *     the encoder happily spends the old bitrate on the new, smaller frame, and we get a
 *     pristine 720p image that still saturates the uplink.
 *
 * Both are best-effort. Older engines reject some constraint shapes, and setParameters
 * throws if the transceiver is mid-negotiation. A failure here degrades to "quality did
 * not change", never to a broken stream, so failures are reported rather than thrown.
 */

export interface ApplyResult {
  constraintsApplied: boolean;
  encodingApplied: boolean;
  error?: string;
}

export async function applyRungToTrack(
  track: LocalVideoTrack,
  rungIndex: number,
): Promise<ApplyResult> {
  const rung = rungAt(rungIndex);
  const result: ApplyResult = { constraintsApplied: false, encodingApplied: false };

  try {
    await track.mediaStreamTrack.applyConstraints(constraintsForRung(rungIndex));
    result.constraintsApplied = true;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }

  const sender = track.sender;
  if (sender) {
    try {
      const parameters = sender.getParameters();
      // getParameters() can legitimately return an empty encodings array before the first
      // negotiation completes; setting parameters then throws InvalidStateError.
      if (parameters.encodings.length > 0) {
        for (const encoding of parameters.encodings) {
          encoding.maxBitrate = rung.maxBitrateBps;
          encoding.maxFramerate = rung.fps;
        }
        await sender.setParameters(parameters);
        result.encodingApplied = true;
      }
    } catch (error) {
      result.error ??= error instanceof Error ? error.message : String(error);
    }
  }

  return result;
}
