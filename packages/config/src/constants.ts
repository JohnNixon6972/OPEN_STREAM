/** Product-level limits and rules shared by client and server. */

export const ROOM = {
  nameMinLength: 1,
  nameMaxLength: 60,
  /** Hard cap. LiveKit is configured to the same number — see infra/livekit/livekit.yaml. */
  maxParticipantsCeiling: 20,
  maxParticipantsFloor: 2,
  defaultMaxParticipants: 10,
  /** Per-user cap on owned rooms, to stop one account filling the database. */
  maxRoomsPerUser: 25,
} as const;

export const INVITE = {
  /** Bytes of entropy behind an invite code (base32 -> ~22 chars, ~110 bits). */
  codeEntropyBytes: 14,
  codeLength: 22,
  defaultTtlHours: 24 * 7,
  maxTtlHours: 24 * 30,
  /** null = unlimited. */
  defaultMaxUses: 25,
  maxUsesCeiling: 500,
  /** Live (unrevoked, unexpired) invites a single room may hold at once. */
  maxActivePerRoom: 10,
} as const;

export const USER = {
  usernameMinLength: 3,
  usernameMaxLength: 24,
  /** Letters, digits, underscore, dot and dash. No spaces, no unicode confusables. */
  usernamePattern: /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,22}[a-zA-Z0-9]$/,
  passwordMinLength: 10,
  passwordMaxLength: 200,
  emailMaxLength: 254,
} as const;

export const SESSION = {
  cookieName: 'gameroom_session',
  csrfCookieName: 'gameroom_csrf',
  csrfHeaderName: 'x-csrf-token',
  /** Bytes of entropy in the opaque session token. */
  tokenEntropyBytes: 32,
  defaultTtlDays: 30,
  /** Refresh `lastUsedAt` at most this often, to avoid a write on every request. */
  touchIntervalMs: 60 * 60 * 1000,
} as const;

/** Presence keys expire on their own so a crashed server cannot leave ghosts behind. */
export const PRESENCE = {
  keyTtlSeconds: 90,
  /** LiveKit webhooks refresh presence; this is the belt-and-braces sweep interval. */
  refreshIntervalSeconds: 30,
} as const;

export const KEYBOARD_SHORTCUTS = [
  { keys: ['M'], action: 'Toggle microphone', id: 'toggle-mic' },
  { keys: ['V'], action: 'Toggle camera', id: 'toggle-camera' },
  { keys: ['S'], action: 'Start / stop screen share', id: 'toggle-share' },
  { keys: ['Esc'], action: 'Stop sharing your screen', id: 'stop-share' },
  { keys: ['Ctrl/⌘', 'Shift', 'M'], action: 'Toggle microphone', id: 'toggle-mic-global' },
  { keys: ['Ctrl/⌘', 'Shift', 'D'], action: 'Developer panel', id: 'toggle-debug' },
  { keys: ['Space'], action: 'Push to talk (hold)', id: 'push-to-talk' },
] as const;

/** LiveKit participant metadata + track-name conventions, shared by both ends. */
export const TRACK = {
  /** Suffix LiveKit gives the screen-share source; we also set an explicit name. */
  screenShareName: 'screen',
  screenShareAudioName: 'screen_audio',
  cameraName: 'camera',
  microphoneName: 'microphone',
} as const;
