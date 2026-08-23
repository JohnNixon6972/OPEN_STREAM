import {
  AUDIO_PROFILE,
  CAMERA_PROFILE,
  SCREEN_SHARE_SCALABILITY_MODE,
  getScreenShareProfile,
  bitrateForFps,
  rungAt,
  shouldUseSimulcast,
  supportsSvc,
  type FrameRateOption,
  type ScreenShareQualityId,
} from '@gameroom/config';
import {
  BackupCodecPolicy,
  Track,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
  type VideoCaptureOptions,
  type VideoCodec,
} from 'livekit-client';
import { preferredCameraCodec, preferredScreenShareCodec, toPolicyCodec } from './codec-detection';

/**
 * Translating a user-facing quality choice into WebRTC parameters.
 *
 * Everything below is a REQUEST. `getDisplayMedia` treats resolution and frame rate as
 * upper bounds it may ignore, and the encoder treats maxBitrate as a ceiling it will fall
 * short of under congestion. That is exactly what we want — there is no way to force a
 * browser past what it can do, and pretending otherwise produces black frames rather than
 * high quality.
 */

export type ScreenShareContentHint = 'motion' | 'detail' | 'text';

export interface ScreenShareRequest {
  quality: ScreenShareQualityId;
  fps: FrameRateOption;
  /** Ask the browser to offer system/tab audio. Ignored where unsupported. */
  withAudio: boolean;
  /**
   * 'motion' for games — tells the encoder to preserve frame rate and accept softness
   * during fast movement. 'text'/'detail' do the opposite and are right for sharing a
   * document or code, where a dropped frame is invisible but blurry text is not.
   */
  contentHint: ScreenShareContentHint;
}

export function buildScreenCaptureOptions(request: ScreenShareRequest): ScreenShareCaptureOptions {
  const profile = getScreenShareProfile(request.quality);

  return {
    // `true` lets the browser show its full picker (screen / window / tab).
    video: true,
    resolution: {
      width: profile.width,
      height: profile.height,
      frameRate: request.fps,
    },
    audio: request.withAudio,
    contentHint: request.contentHint,
    // Offer "share system audio" in the picker. Chromium-only; other browsers ignore it.
    systemAudio: request.withAudio ? 'include' : 'exclude',
    // Let the user switch which window they are sharing mid-session without re-publishing.
    surfaceSwitching: 'include',
    // Sharing the GameRoom tab itself produces an infinite hall of mirrors. Hide it.
    selfBrowserSurface: 'exclude',
    // Keep game audio audible on the sharer's own speakers while it is being captured;
    // without this Chrome mutes local playback of the captured tab.
    suppressLocalAudioPlayback: false,
  };
}

export function buildScreenPublishOptions(request: ScreenShareRequest): TrackPublishOptions {
  const profile = getScreenShareProfile(request.quality);
  const codec = preferredScreenShareCodec();
  const policyCodec = toPolicyCodec(codec);
  const maxBitrate = bitrateForFps(profile.maxBitrateBps, request.fps);

  return {
    name: 'screen',
    source: Track.Source.ScreenShare,
    videoCodec: codec,
    videoEncoding: { maxBitrate, maxFramerate: request.fps },
    // LiveKit prefers screenShareEncoding for screen-sourced tracks; set both so the
    // ceiling applies whichever path the SDK takes.
    screenShareEncoding: { maxBitrate, maxFramerate: request.fps },

    // Simulcast only for codecs without SVC — see packages/config/src/codecs.ts for why.
    simulcast: shouldUseSimulcast(policyCodec),
    ...(supportsSvc(policyCodec) ? { scalabilityMode: SCREEN_SHARE_SCALABILITY_MODE } : {}),

    // THE most important line for gaming. Under congestion the browser may either drop
    // resolution or drop frame rate. For a game HUD, blurring the text is far worse than
    // shedding frames, and shedding frames is what the temporal SVC layers are for.
    degradationPreference: 'maintain-resolution',

    // If a subscriber cannot decode AV1/VP9, fall back for everyone rather than leaving
    // them with a black tile. PREFER_REGRESSION only pays the cost when it is needed —
    // encoding a second full-resolution stream permanently (SIMULCAST) would be brutal at
    // 1440p60.
    backupCodec: true,
    backupCodecPolicy: BackupCodecPolicy.PREFER_REGRESSION,
  };
}

/** Publish options for the screen-share AUDIO track (game sound). */
export function buildScreenAudioPublishOptions(): TrackPublishOptions {
  return {
    name: 'screen_audio',
    source: Track.Source.ScreenShareAudio,
    // Game/music audio, not speech: give it stereo and a real bitrate. DTX (which cuts
    // transmission during silence) is disabled because it mangles continuous audio.
    audioPreset: {
      maxBitrate: AUDIO_PROFILE.screenShareAudioBitrateBps,
      priority: 'high',
    },
    dtx: false,
    red: true,
    forceStereo: true,
  };
}

export function buildMicrophonePublishOptions(): TrackPublishOptions {
  return {
    name: 'microphone',
    source: Track.Source.Microphone,
    audioPreset: { maxBitrate: AUDIO_PROFILE.microphoneBitrateBps, priority: 'high' },
    // Discontinuous transmission: stop sending during silence. Big bandwidth win in a
    // room where most people are listening, and inaudible for speech.
    dtx: true,
    // Redundant encoding — resends previous audio frames alongside new ones, so a single
    // lost packet does not become an audible gap. Cheap insurance at 32 kbps.
    red: true,
  };
}

/**
 * Camera publish options.
 *
 * `isScreenSharing` matters: brief §11 requires that a webcam must not eat the upload
 * budget a game share needs. When sharing, the camera drops to 360p/400kbps — about 2% of
 * an Ultra screen share, and still more than enough for a tile rendered ~180px wide.
 */
export function buildCameraPublishOptions(isScreenSharing: boolean): TrackPublishOptions {
  const codec = preferredCameraCodec();
  const maxBitrate = isScreenSharing
    ? CAMERA_PROFILE.sharingMaxBitrateBps
    : CAMERA_PROFILE.maxBitrateBps;

  return {
    name: 'camera',
    source: Track.Source.Camera,
    videoCodec: codec,
    videoEncoding: { maxBitrate, maxFramerate: CAMERA_PROFILE.fps },
    simulcast: true,
    // Opposite of screen share: for a face, a smooth low-res image beats a sharp stutter.
    degradationPreference: 'maintain-framerate',
  };
}

export function buildCameraCaptureOptions(isScreenSharing: boolean): VideoCaptureOptions {
  return {
    resolution: {
      width: isScreenSharing ? CAMERA_PROFILE.sharingWidth : CAMERA_PROFILE.width,
      height: isScreenSharing ? CAMERA_PROFILE.sharingHeight : CAMERA_PROFILE.height,
      frameRate: CAMERA_PROFILE.fps,
    },
  };
}

/** Constraints for a given rung of the degradation ladder, used by the adaptive controller. */
export function constraintsForRung(rungIndex: number): MediaTrackConstraints {
  const rung = rungAt(rungIndex);
  return {
    width: { max: rung.width },
    height: { max: rung.height },
    frameRate: { max: rung.fps },
  };
}

export function codecLabel(codec: VideoCodec | undefined): string {
  if (!codec) return 'negotiated';
  return codec.toUpperCase();
}
