import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, normalizePreferences } from '@/lib/preferences';

/**
 * localStorage contents are attacker-editable and can be left over from an older build,
 * so normalisation has to survive absolutely anything without throwing. A crash here
 * would happen at module load and take down the whole app before it rendered.
 */
describe('normalizePreferences', () => {
  it('returns defaults for junk input', () => {
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences('a string')).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences(42)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences([])).toEqual(DEFAULT_PREFERENCES);
  });

  it('keeps valid values', () => {
    const result = normalizePreferences({
      audioInputId: 'mic-1',
      screenShareQuality: 'ultra',
      screenShareFps: 30,
      pushToTalk: true,
      theme: 'light',
      masterVolume: 0.5,
    });
    expect(result.audioInputId).toBe('mic-1');
    expect(result.screenShareQuality).toBe('ultra');
    expect(result.screenShareFps).toBe(30);
    expect(result.pushToTalk).toBe(true);
    expect(result.theme).toBe('light');
    expect(result.masterVolume).toBe(0.5);
  });

  it('rejects a quality id from an older or forged build', () => {
    expect(normalizePreferences({ screenShareQuality: 'potato' }).screenShareQuality).toBe(
      DEFAULT_PREFERENCES.screenShareQuality,
    );
  });

  it('rejects an unsupported frame rate', () => {
    expect(normalizePreferences({ screenShareFps: 144 }).screenShareFps).toBe(
      DEFAULT_PREFERENCES.screenShareFps,
    );
  });

  it('clamps volumes into range instead of trusting them', () => {
    expect(normalizePreferences({ masterVolume: 99 }).masterVolume).toBe(2);
    expect(normalizePreferences({ masterVolume: -5 }).masterVolume).toBe(0);
    expect(normalizePreferences({ masterVolume: Number.NaN }).masterVolume).toBe(
      DEFAULT_PREFERENCES.masterVolume,
    );
  });

  it('drops non-numeric per-participant volumes', () => {
    const result = normalizePreferences({
      participantVolumes: { good: 0.8, bad: 'loud', worse: null, huge: 50 },
    });
    expect(result.participantVolumes).toEqual({ good: 0.8, huge: 2 });
  });

  it('coerces a wrong-typed boolean back to its default', () => {
    expect(normalizePreferences({ pushToTalk: 'yes' }).pushToTalk).toBe(
      DEFAULT_PREFERENCES.pushToTalk,
    );
  });

  it('falls back to dark for an unknown theme', () => {
    expect(normalizePreferences({ theme: 'neon' }).theme).toBe('dark');
  });

  it('treats an empty device id as "system default"', () => {
    expect(normalizePreferences({ audioInputId: '' }).audioInputId).toBeNull();
  });

  it('never returns the shared defaults object itself', () => {
    const result = normalizePreferences(null);
    result.masterVolume = 0.1;
    expect(DEFAULT_PREFERENCES.masterVolume).toBe(1);
  });
});
