import { describe, expect, it } from 'vitest';
import {
  CAMERA_CODEC_PREFERENCE,
  SCREEN_SHARE_CODEC_PREFERENCE,
  chooseVideoCodec,
  shouldUseSimulcast,
  supportsSvc,
  type VideoCodec,
} from '@gameroom/config';

describe('chooseVideoCodec', () => {
  it('picks the most preferred codec the browser can encode', () => {
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, ['h264', 'vp9', 'av1'])).toBe('av1');
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, ['h264', 'vp9'])).toBe('vp9');
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, ['h264'])).toBe('h264');
  });

  it('ignores support order and honours OUR preference order', () => {
    // Browser reports h264 first; we still want av1.
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, ['h264', 'av1'])).toBe('av1');
  });

  it('returns null rather than forcing an unsupported codec', () => {
    // A Safari-like browser that only reports vp8 gets no screen-share preference at all;
    // WebRTC negotiates instead of us breaking the call by demanding AV1.
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, ['vp8'])).toBeNull();
    expect(chooseVideoCodec(SCREEN_SHARE_CODEC_PREFERENCE, [])).toBeNull();
  });

  it('prefers VP9 over AV1 for camera, where encode cost outweighs compression', () => {
    expect(chooseVideoCodec(CAMERA_CODEC_PREFERENCE, ['av1', 'vp9', 'h264'])).toBe('vp9');
  });

  it('never offers VP8 for screen share', () => {
    expect(SCREEN_SHARE_CODEC_PREFERENCE).not.toContain('vp8');
  });

  it('always keeps H.264 as the compatibility floor', () => {
    expect(SCREEN_SHARE_CODEC_PREFERENCE).toContain('h264');
    expect(CAMERA_CODEC_PREFERENCE).toContain('h264');
  });
});

describe('simulcast vs SVC', () => {
  it('uses simulcast for codecs without SVC', () => {
    expect(shouldUseSimulcast('h264')).toBe(true);
    expect(shouldUseSimulcast('vp8')).toBe(true);
  });

  it('uses SVC instead of simulcast for AV1 and VP9', () => {
    for (const codec of ['av1', 'vp9'] as VideoCodec[]) {
      expect(shouldUseSimulcast(codec)).toBe(false);
      expect(supportsSvc(codec)).toBe(true);
    }
  });

  it('falls back to simulcast when no codec was chosen', () => {
    expect(shouldUseSimulcast(null)).toBe(true);
    expect(supportsSvc(null)).toBe(false);
  });

  it('never enables both mechanisms for the same codec', () => {
    for (const codec of ['av1', 'vp9', 'h264', 'vp8', null] as (VideoCodec | null)[]) {
      expect(shouldUseSimulcast(codec) && supportsSvc(codec)).toBe(false);
    }
  });
});
