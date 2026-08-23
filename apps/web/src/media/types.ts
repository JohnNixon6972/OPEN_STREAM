import type { SampledQuality } from './adaptive-quality';

/** View models the UI renders. Kept free of LiveKit objects so components stay dumb. */

export type RoomStatus =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';

export interface ParticipantView {
  identity: string;
  name: string;
  isLocal: boolean;
  avatarUrl: string | null;
  /** Has an unmuted microphone track. */
  micEnabled: boolean;
  /** Has published a microphone track at all (muted or not). */
  micPublished: boolean;
  cameraEnabled: boolean;
  isScreenSharing: boolean;
  isSpeaking: boolean;
  connectionQuality: SampledQuality;
  volume: number;
}

export interface ScreenShareView {
  /** Track SID — stable identity for the stream. */
  id: string;
  participantIdentity: string;
  participantName: string;
  isLocal: boolean;
  /** The publisher is also sending system/game audio with this share. */
  hasAudio: boolean;
}

export interface LocalMediaState {
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  screenShareHasAudio: boolean;
  /** True while a device is being acquired, so buttons can show a spinner. */
  pending: 'microphone' | 'camera' | 'screen' | null;
}

export interface AdaptiveState {
  rung: number;
  label: string;
  reason: string;
  /** Last direction the controller moved, for a subtle UI hint. */
  lastDirection: 'up' | 'down' | 'hold';
}
