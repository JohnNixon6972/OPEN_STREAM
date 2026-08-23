import { describe, expect, it } from 'vitest';
import {
  DEGRADATION_LADDER,
  LADDER_FLOOR,
  SCREEN_SHARE_PROFILES,
  SCREEN_SHARE_QUALITY_IDS,
  bitrateForFps,
  clampRung,
  getScreenShareProfile,
  isFrameRateOption,
  isScreenShareQualityId,
  rungAt,
} from '@gameroom/config';

describe('screen share profiles', () => {
  it('defines every advertised quality id', () => {
    for (const id of SCREEN_SHARE_QUALITY_IDS) {
      expect(getScreenShareProfile(id).id).toBe(id);
    }
  });

  it('matches the resolutions the product promises', () => {
    expect(SCREEN_SHARE_PROFILES.balanced.height).toBe(1080);
    expect(SCREEN_SHARE_PROFILES.high.height).toBe(1080);
    expect(SCREEN_SHARE_PROFILES.ultra.height).toBe(1440);
    expect(SCREEN_SHARE_PROFILES.maximum.height).toBe(2160);
  });

  it('never caps a profile below 1080p60 — the stated minimum target', () => {
    for (const id of SCREEN_SHARE_QUALITY_IDS) {
      const profile = SCREEN_SHARE_PROFILES[id];
      expect(profile.height).toBeGreaterThanOrEqual(1080);
      expect(profile.defaultFps).toBe(60);
    }
  });

  it('advertises bitrates that actually bracket the target', () => {
    for (const id of SCREEN_SHARE_QUALITY_IDS) {
      const profile = SCREEN_SHARE_PROFILES[id];
      expect(profile.maxBitrateBps).toBeGreaterThanOrEqual(profile.targetBitrateBps);
    }
  });

  it('increases bitrate monotonically with quality', () => {
    const order = ['balanced', 'high', 'ultra', 'maximum'] as const;
    for (let i = 1; i < order.length; i += 1) {
      const previous = SCREEN_SHARE_PROFILES[order[i - 1]!];
      const current = SCREEN_SHARE_PROFILES[order[i]!];
      expect(current.maxBitrateBps).toBeGreaterThan(previous.maxBitrateBps);
    }
  });

  it('starts each profile at the ladder rung matching its resolution', () => {
    for (const id of SCREEN_SHARE_QUALITY_IDS) {
      const profile = SCREEN_SHARE_PROFILES[id];
      const rung = rungAt(profile.startRung);
      expect(rung.height).toBe(profile.height);
    }
  });
});

describe('bitrateForFps', () => {
  it('leaves 60 FPS untouched', () => {
    expect(bitrateForFps(20_000_000, 60)).toBe(20_000_000);
  });

  it('reduces — but does not halve — the budget at 30 FPS', () => {
    const halved = bitrateForFps(20_000_000, 30);
    expect(halved).toBeLessThan(20_000_000);
    // Screen content does not get twice as cheap at half the frame rate.
    expect(halved).toBeGreaterThan(10_000_000);
  });
});

describe('degradation ladder', () => {
  it('descends monotonically in pixels-per-second', () => {
    for (let i = 1; i < DEGRADATION_LADDER.length; i += 1) {
      const previous = DEGRADATION_LADDER[i - 1]!;
      const current = DEGRADATION_LADDER[i]!;
      const previousLoad = previous.width * previous.height * previous.fps;
      const currentLoad = current.width * current.height * current.fps;
      expect(currentLoad).toBeLessThan(previousLoad);
    }
  });

  it('descends monotonically in bitrate', () => {
    for (let i = 1; i < DEGRADATION_LADDER.length; i += 1) {
      expect(DEGRADATION_LADDER[i]!.maxBitrateBps).toBeLessThan(
        DEGRADATION_LADDER[i - 1]!.maxBitrateBps,
      );
    }
  });

  it('follows the exact sequence the brief specifies: 1440p60 → 1080p60 → 1080p30 → 720p30', () => {
    const labels = DEGRADATION_LADDER.map((rung) => rung.label);
    const start = labels.indexOf('1440p60');
    expect(labels.slice(start, start + 4)).toEqual(['1440p60', '1080p60', '1080p30', '720p30']);
  });

  it('gives up resolution before frame rate above 1080p', () => {
    // 2160p60 -> 1440p60 -> 1080p60: frame rate stays at 60 the whole way down.
    expect(DEGRADATION_LADDER[0]!.fps).toBe(60);
    expect(DEGRADATION_LADDER[1]!.fps).toBe(60);
    expect(DEGRADATION_LADDER[2]!.fps).toBe(60);
  });
});

describe('rung helpers', () => {
  it('clamps out-of-range indices instead of throwing', () => {
    expect(clampRung(-5)).toBe(0);
    expect(clampRung(999)).toBe(LADDER_FLOOR);
    expect(clampRung(Number.NaN)).toBe(LADDER_FLOOR);
  });

  it('always returns a real rung', () => {
    expect(rungAt(-1).label).toBe(DEGRADATION_LADDER[0]!.label);
    expect(rungAt(999).label).toBe(DEGRADATION_LADDER[LADDER_FLOOR]!.label);
  });
});

describe('type guards', () => {
  it('accepts only real quality ids', () => {
    expect(isScreenShareQualityId('ultra')).toBe(true);
    expect(isScreenShareQualityId('potato')).toBe(false);
    expect(isScreenShareQualityId(undefined)).toBe(false);
  });

  it('accepts only 30 and 60 FPS', () => {
    expect(isFrameRateOption(60)).toBe(true);
    expect(isFrameRateOption(30)).toBe(true);
    expect(isFrameRateOption(24)).toBe(false);
    expect(isFrameRateOption('60')).toBe(false);
  });
});
