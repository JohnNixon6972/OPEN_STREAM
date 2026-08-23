import {
  DEFAULT_SCREEN_SHARE_FPS,
  DEFAULT_SCREEN_SHARE_QUALITY,
  isFrameRateOption,
  isScreenShareQualityId,
} from '@gameroom/config';
import type { UserPreferences } from '@/types/api';

/**
 * Local user preferences.
 *
 * localStorage, not the database, and deliberately so: these are per-DEVICE settings.
 * A deviceId that identifies "Blue Yeti" on the user's desktop is meaningless on their
 * laptop, and syncing it would actively break the other machine. The same reasoning
 * applies to push-to-talk and volume — they are properties of where you are sitting.
 *
 * Everything is read defensively. localStorage can be unavailable (private mode, blocked
 * cookies, SSR) and its contents can be arbitrary — a user can edit it, and an old build
 * can have written a different shape. A bad value must fall back to the default, never
 * crash the app on boot.
 */

const STORAGE_KEY = 'gameroom.preferences.v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  audioInputId: null,
  audioOutputId: null,
  videoInputId: null,
  screenShareQuality: DEFAULT_SCREEN_SHARE_QUALITY,
  screenShareFps: DEFAULT_SCREEN_SHARE_FPS,
  shareSystemAudio: true,
  pushToTalk: false,
  pushToTalkKey: 'Space',
  theme: 'dark',
  masterVolume: 1,
  participantVolumes: {},
  debugPanelEnabled: false,
  noiseSuppression: true,
  echoCancellation: true,
};

function asString(value: unknown, fallback: string | null): string | null {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.min(2, Math.max(0, value));
}

/** Coerce arbitrary stored JSON into a valid preferences object. */
export function normalizePreferences(raw: unknown): UserPreferences {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_PREFERENCES };
  const input = raw as Record<string, unknown>;

  const volumes: Record<string, number> = {};
  if (typeof input.participantVolumes === 'object' && input.participantVolumes !== null) {
    for (const [key, value] of Object.entries(
      input.participantVolumes as Record<string, unknown>,
    )) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        volumes[key] = Math.min(2, Math.max(0, value));
      }
    }
  }

  const theme = input.theme;

  return {
    audioInputId: asString(input.audioInputId, DEFAULT_PREFERENCES.audioInputId),
    audioOutputId: asString(input.audioOutputId, DEFAULT_PREFERENCES.audioOutputId),
    videoInputId: asString(input.videoInputId, DEFAULT_PREFERENCES.videoInputId),
    screenShareQuality: isScreenShareQualityId(input.screenShareQuality)
      ? input.screenShareQuality
      : DEFAULT_PREFERENCES.screenShareQuality,
    screenShareFps: isFrameRateOption(input.screenShareFps)
      ? input.screenShareFps
      : DEFAULT_PREFERENCES.screenShareFps,
    shareSystemAudio: asBoolean(input.shareSystemAudio, DEFAULT_PREFERENCES.shareSystemAudio),
    pushToTalk: asBoolean(input.pushToTalk, DEFAULT_PREFERENCES.pushToTalk),
    pushToTalkKey: asString(input.pushToTalkKey, DEFAULT_PREFERENCES.pushToTalkKey) ?? 'Space',
    theme: theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'dark',
    masterVolume: asVolume(input.masterVolume, DEFAULT_PREFERENCES.masterVolume),
    participantVolumes: volumes,
    debugPanelEnabled: asBoolean(input.debugPanelEnabled, DEFAULT_PREFERENCES.debugPanelEnabled),
    noiseSuppression: asBoolean(input.noiseSuppression, DEFAULT_PREFERENCES.noiseSuppression),
    echoCancellation: asBoolean(input.echoCancellation, DEFAULT_PREFERENCES.echoCancellation),
  };
}

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(preferences: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Quota exceeded or storage disabled. Preferences are a convenience — losing them is
    // not worth interrupting the user over.
  }
}
