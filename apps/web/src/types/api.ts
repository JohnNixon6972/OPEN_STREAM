import type { ScreenShareQualityId, FrameRateOption } from '@gameroom/config';

/**
 * Data-transfer objects — the exact shapes crossing the network.
 *
 * Kept separate from the Prisma models on purpose: a DTO is a deliberate, reviewable
 * decision about what leaves the server. `passwordHash`, `tokenHash` and `ipHash` exist
 * on the models and must never appear here, and having the boundary explicit means adding
 * a field to a model cannot silently start leaking it.
 */

export type RoomRoleDto = 'OWNER' | 'MODERATOR' | 'MEMBER';

export interface UserDto {
  id: string;
  username: string;
  avatarUrl: string | null;
}

export interface AccountDto extends UserDto {
  email: string;
  createdAt: string;
}

export interface RoomSummaryDto {
  id: string;
  name: string;
  role: RoomRoleDto;
  memberCount: number;
  /** Participants connected right now, from Redis presence. */
  onlineCount: number;
  maxParticipants: number;
  isOwner: boolean;
  createdAt: string;
  /** When the requesting user was last connected. Drives "Recent rooms" ordering. */
  lastSeenAt: string;
}

export interface RoomMemberDto {
  id: string;
  user: UserDto;
  role: RoomRoleDto;
  joinedAt: string;
  isOnline: boolean;
}

export interface RoomDetailDto {
  id: string;
  name: string;
  maxParticipants: number;
  isPrivate: boolean;
  createdAt: string;
  owner: UserDto;
  role: RoomRoleDto;
  isOwner: boolean;
  canModerate: boolean;
  members: RoomMemberDto[];
  onlineCount: number;
}

export interface InviteDto {
  id: string;
  code: string;
  url: string;
  createdBy: UserDto;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

/** Deliberately minimal — shown to someone who is not yet a member. */
export interface InvitePreviewDto {
  valid: boolean;
  /** Present only when valid. */
  roomName?: string;
  memberCount?: number;
  onlineCount?: number;
  /** Present only when invalid; a user-facing explanation. */
  reason?: string;
  /** True when the viewer is already a member and can just walk in. */
  alreadyMember?: boolean;
}

export interface LiveKitTokenDto {
  token: string;
  /** WebSocket URL the client should connect to. */
  url: string;
  roomName: string;
  identity: string;
  /** Extra ICE servers configured out-of-band (TURN). Usually empty — LiveKit supplies
   *  its own list — but lets a deployment inject credentials without a LiveKit restart. */
  iceServers: IceServerDto[];
  /** Echo of the room's concurrent-participant ceiling, for client-side messaging. */
  maxParticipants: number;
  canPublish: boolean;
}

export interface IceServerDto {
  urls: string[];
  username?: string;
  credential?: string;
}

/** Local, non-authoritative preferences persisted in localStorage. */
export interface UserPreferences {
  audioInputId: string | null;
  audioOutputId: string | null;
  videoInputId: string | null;
  screenShareQuality: ScreenShareQualityId;
  screenShareFps: FrameRateOption;
  shareSystemAudio: boolean;
  pushToTalk: boolean;
  pushToTalkKey: string;
  theme: 'dark' | 'light' | 'system';
  masterVolume: number;
  /** Per-participant volume, keyed by LiveKit identity. */
  participantVolumes: Record<string, number>;
  debugPanelEnabled: boolean;
  noiseSuppression: boolean;
  echoCancellation: boolean;
}

export interface ApiEnvelopeSuccess<T> {
  data: T;
}
export interface ApiEnvelopeFailure {
  error: { code: string; message: string; fields?: Record<string, string[]> };
}
export type ApiEnvelope<T> = ApiEnvelopeSuccess<T> | ApiEnvelopeFailure;
