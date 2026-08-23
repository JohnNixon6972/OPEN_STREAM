'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ConnectionState,
  DisconnectReason,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
  VideoQuality,
  type LocalTrack,
  type RemoteParticipant,
  type RemoteTrackPublication,
} from 'livekit-client';
import {
  AUDIO_PROFILE,
  CAMERA_PROFILE,
  PRESENCE,
  getScreenShareProfile,
  rungAt,
  type FrameRateOption,
  type ScreenShareQualityId,
} from '@gameroom/config';
import { api, ApiClientError } from '@/lib/api-client';
import type { LiveKitTokenDto } from '@/types/api';
import { usePreferences } from '@/hooks/use-preferences';
import { AdaptiveQualityController } from './adaptive-quality';
import { applyRungToTrack } from './apply-quality';
import type { BrowserCapabilities } from './capabilities';
import { useCapabilities } from './use-capabilities';
import { describeConnectionError, describeMediaError, type DescribedMediaError } from './errors';
import {
  buildCameraCaptureOptions,
  buildCameraPublishOptions,
  buildMicrophonePublishOptions,
  buildScreenAudioPublishOptions,
  buildScreenCaptureOptions,
  buildScreenPublishOptions,
  type ScreenShareRequest,
} from './screen-share';
import { collectStats, createStatsCursor, type MediaStatsSnapshot } from './stats';
import type {
  AdaptiveState,
  LocalMediaState,
  ParticipantView,
  RoomStatus,
  ScreenShareView,
} from './types';

/**
 * The LiveKit room, wrapped for React.
 *
 * ARCHITECTURE NOTE. The `Room` object is imperative, long-lived and mutable; React state
 * is declarative and immutable. Bridging them naively — putting the Room in state, or
 * re-reading it during render — produces either stale UI or a render loop. The approach
 * here:
 *
 *   * The Room lives in a ref. It is created once and never replaces itself.
 *   * LiveKit events call `syncState()`, which projects the Room into plain view models.
 *   * Anything high-frequency (audio levels, WebRTC stats) is deliberately NOT in this
 *     state. Stats live in a separate hook that only the debug panel subscribes to, so a
 *     2 Hz stats poll cannot re-render the participant list.
 *
 * SUBSCRIPTION POLICY (brief §15). We connect with `autoSubscribe: false` and decide
 * per-track. Audio is always subscribed — voice must never depend on layout. Video is
 * subscribed only for what is on screen, and the featured screen share is requested at
 * HIGH quality while other shares sit at LOW. Combined with `adaptiveStream`, which asks
 * for a layer matching the actual <video> element size, an unwatched 1440p60 share costs
 * a thumbnail's worth of bandwidth instead of 30 Mbps.
 */

export interface RoomContextValue {
  room: Room | null;
  status: RoomStatus;
  error: DescribedMediaError | null;
  participants: ParticipantView[];
  screenShares: ScreenShareView[];
  featuredShareId: string | null;
  localState: LocalMediaState;
  capabilities: BrowserCapabilities;
  adaptive: AdaptiveState;
  /** Browsers block audio until a user gesture; true means we need one. */
  needsAudioUnlock: boolean;
  maxParticipants: number;

  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  unlockAudio: () => Promise<void>;
  setFeaturedShare: (id: string | null) => void;
  setMicrophoneEnabled: (enabled: boolean) => Promise<void>;
  toggleMicrophone: () => Promise<void>;
  setCameraEnabled: (enabled: boolean) => Promise<void>;
  toggleCamera: () => Promise<void>;
  startScreenShare: (request: ScreenShareRequest) => Promise<void>;
  stopScreenShare: () => Promise<void>;
  changeScreenShareQuality: (quality: ScreenShareQualityId, fps: FrameRateOption) => Promise<void>;
  setParticipantVolume: (identity: string, volume: number) => void;
  collectDebugStats: () => Promise<MediaStatsSnapshot | null>;
}

const RoomStateContext = createContext<RoomContextValue | null>(null);

interface RoomProviderProps {
  roomId: string;
  /**
   * The signed-in user's name, already known from the server render. LiveKit only
   * populates `localParticipant.name` once the join round-trip completes, so without
   * this the local row renders as an anonymous "(you)" for the first second — and stays
   * that way forever if the connection fails.
   */
  localUsername: string;
  /** Passed straight through to the token endpoint for invite-link joins. */
  inviteCode?: string | undefined;
  /** Devices/settings chosen on the pre-join screen. */
  initialMicEnabled: boolean;
  initialCameraEnabled: boolean;
  children: React.ReactNode;
}

const DEFAULT_LOCAL_STATE: LocalMediaState = {
  micEnabled: false,
  cameraEnabled: false,
  screenSharing: false,
  screenShareHasAudio: false,
  pending: null,
};

export function RoomProvider({
  roomId,
  localUsername,
  inviteCode,
  initialMicEnabled,
  initialCameraEnabled,
  children,
}: RoomProviderProps) {
  const { preferences } = usePreferences();

  const controllerRef = useRef<AdaptiveQualityController | null>(null);
  const statsCursorRef = useRef(createStatsCursor());
  const featuredRef = useRef<string | null>(null);
  const connectingRef = useRef(false);
  // Preferences are read inside long-lived callbacks and LiveKit event handlers; a ref
  // keeps those closures current without making every callback depend on the whole
  // object. Written in an effect, never during render — a render-phase ref write is not
  // safe under concurrent rendering.
  const preferencesRef = useRef(preferences);
  useEffect(() => {
    preferencesRef.current = preferences;
  });

  const [status, setStatus] = useState<RoomStatus>('idle');
  const [error, setError] = useState<DescribedMediaError | null>(null);
  const [participants, setParticipants] = useState<ParticipantView[]>([]);
  const [screenShares, setScreenShares] = useState<ScreenShareView[]>([]);
  const [featuredShareId, setFeaturedShareIdState] = useState<string | null>(null);
  const [localState, setLocalState] = useState<LocalMediaState>(DEFAULT_LOCAL_STATE);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [maxParticipants, setMaxParticipants] = useState(20);
  const capabilities = useCapabilities();
  const [adaptive, setAdaptive] = useState<AdaptiveState>(() => ({
    rung: getScreenShareProfile(preferences.screenShareQuality).startRung,
    label: rungAt(getScreenShareProfile(preferences.screenShareQuality).startRung).label,
    reason: 'Not sharing',
    lastDirection: 'hold',
  }));

  /**
   * The Room is constructed exactly once, in a state initializer.
   *
   * Not in an effect: creating it there means the first render sees `null`, and the
   * setState needed to publish it triggers a second render pass for something that can
   * never change. The SSR guard exists only for safety — RoomProvider is mounted after a
   * click, so it never renders on the server.
   */
  const [room] = useState<Room | null>(() => {
    if (typeof window === 'undefined') return null;

    return new Room({
      // Request the layer that matches the rendered element size, and pause tracks whose
      // element is off screen. This is the single biggest bandwidth win in a room with
      // several shares.
      adaptiveStream: true,
      // Let the SFU tell publishers to stop producing layers nobody is consuming.
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: preferences.echoCancellation,
        noiseSuppression: preferences.noiseSuppression,
        autoGainControl: true,
        ...(preferences.audioInputId ? { deviceId: preferences.audioInputId } : {}),
      },
      videoCaptureDefaults: {
        resolution: {
          width: CAMERA_PROFILE.width,
          height: CAMERA_PROFILE.height,
          frameRate: CAMERA_PROFILE.fps,
        },
        ...(preferences.videoInputId ? { deviceId: preferences.videoInputId } : {}),
      },
      publishDefaults: {
        dtx: true,
        red: true,
        audioPreset: { maxBitrate: AUDIO_PROFILE.microphoneBitrateBps },
      },
      // Stop publishing when the tab is hidden? No — a user alt-tabbing INTO their game is
      // the single most common state in this product. Keep everything running.
      disconnectOnPageLeave: false,
      stopLocalTrackOnUnpublish: true,
    });
    // Only the initial render's preferences seed the Room; every publish call passes the
    // current values explicitly, so a later change is never lost.
  });

  /** Project the imperative Room into plain view models. */
  const syncState = useCallback(() => {
    if (!room) return;

    const volumes = preferencesRef.current.participantVolumes;
    const views: ParticipantView[] = [];
    const shares: ScreenShareView[] = [];

    const addParticipant = (
      participant: Room['localParticipant'] | RemoteParticipant,
      isLocal: boolean,
    ) => {
      const micPublication = participant.getTrackPublication(Track.Source.Microphone);
      const cameraPublication = participant.getTrackPublication(Track.Source.Camera);
      const screenPublication = participant.getTrackPublication(Track.Source.ScreenShare);
      const screenAudioPublication = participant.getTrackPublication(Track.Source.ScreenShareAudio);

      let avatarUrl: string | null = null;
      if (participant.metadata) {
        try {
          const parsed = JSON.parse(participant.metadata) as { avatarUrl?: string | null };
          avatarUrl = parsed.avatarUrl ?? null;
        } catch {
          // Metadata is set by our own token endpoint, but a malformed value must not
          // take down the participant list.
        }
      }

      views.push({
        identity: participant.identity,
        name: participant.name || (isLocal ? localUsername : participant.identity),
        isLocal,
        avatarUrl,
        micEnabled: Boolean(micPublication && !micPublication.isMuted),
        micPublished: Boolean(micPublication),
        cameraEnabled: Boolean(cameraPublication && !cameraPublication.isMuted),
        isScreenSharing: Boolean(screenPublication),
        isSpeaking: participant.isSpeaking,
        connectionQuality: participant.connectionQuality,
        volume: volumes[participant.identity] ?? 1,
      });

      if (screenPublication) {
        shares.push({
          id: screenPublication.trackSid,
          participantIdentity: participant.identity,
          participantName: participant.name || (isLocal ? localUsername : participant.identity),
          isLocal,
          hasAudio: Boolean(screenAudioPublication),
        });
      }
    };

    addParticipant(room.localParticipant, true);
    for (const remote of room.remoteParticipants.values()) addParticipant(remote, false);

    // Stable ordering: sharers first (they are what people came to see), then speakers,
    // then alphabetical. Without a deterministic sort the list reshuffles on every event.
    views.sort((a, b) => {
      if (a.isScreenSharing !== b.isScreenSharing) return a.isScreenSharing ? -1 : 1;
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    setParticipants(views);
    setScreenShares(shares);

    const localScreen = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    const localScreenAudio = room.localParticipant.getTrackPublication(
      Track.Source.ScreenShareAudio,
    );
    const localMic = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const localCamera = room.localParticipant.getTrackPublication(Track.Source.Camera);

    setLocalState((current) => ({
      ...current,
      micEnabled: Boolean(localMic && !localMic.isMuted),
      cameraEnabled: Boolean(localCamera && !localCamera.isMuted),
      screenSharing: Boolean(localScreen),
      screenShareHasAudio: Boolean(localScreenAudio),
    }));

    // If the featured stream vanished (its owner stopped sharing), fall back to whatever
    // is still live rather than leaving the stage blank.
    const stillLive = shares.some((share) => share.id === featuredRef.current);
    if (!stillLive) {
      const next = shares[0]?.id ?? null;
      featuredRef.current = next;
      setFeaturedShareIdState(next);
    }
  }, [room, localUsername]);

  /**
   * Decide what to subscribe to. Called after any track/participant change and whenever
   * the featured stream changes.
   */
  const applySubscriptions = useCallback(() => {
    if (!room) return;

    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        const remote = publication as RemoteTrackPublication;

        if (remote.kind === Track.Kind.Audio) {
          // Voice and game audio always on. Bandwidth is trivial and a muted-by-layout
          // participant would be a serious bug in a communication app.
          if (!remote.isSubscribed) remote.setSubscribed(true);
          continue;
        }

        if (remote.source === Track.Source.ScreenShare) {
          if (!remote.isSubscribed) remote.setSubscribed(true);
          // Featured gets full quality; the rest are thumbnails. adaptiveStream will
          // refine this further from the rendered element size.
          remote.setVideoQuality(
            remote.trackSid === featuredRef.current ? VideoQuality.HIGH : VideoQuality.LOW,
          );
          continue;
        }

        if (remote.source === Track.Source.Camera) {
          // Camera tiles are small by design (brief §13) — never request a high layer.
          if (!remote.isSubscribed) remote.setSubscribed(true);
          remote.setVideoQuality(VideoQuality.LOW);
        }
      }
    }
  }, [room]);

  const setFeaturedShare = useCallback(
    (id: string | null) => {
      featuredRef.current = id;
      setFeaturedShareIdState(id);
      applySubscriptions();
    },
    [applySubscriptions],
  );

  /* ------------------------------------------------------------------ connect */

  const connect = useCallback(async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setStatus('connecting');
    setError(null);

    try {
      const tokenResponse = await api.post<LiveKitTokenDto>('/api/livekit/token', {
        roomId,
        ...(inviteCode ? { inviteCode } : {}),
      });

      setMaxParticipants(tokenResponse.maxParticipants);

      if (!room) throw new Error('Media is not available in this environment.');

      await room.connect(tokenResponse.url, tokenResponse.token, {
        // We choose subscriptions ourselves — see applySubscriptions.
        autoSubscribe: false,
        // Only override ICE servers when the deployment explicitly configured TURN out of
        // band. Setting this unconditionally would REPLACE the servers LiveKit supplies
        // during signalling, which is a classic way to break connectivity.
        ...(tokenResponse.iceServers.length > 0
          ? { rtcConfig: { iceServers: tokenResponse.iceServers } }
          : {}),
      });

      setStatus('connected');
      syncState();
      applySubscriptions();

      // Honour the pre-join choices now that we are in.
      if (initialMicEnabled) {
        await room.localParticipant
          .setMicrophoneEnabled(true, undefined, buildMicrophonePublishOptions())
          .catch((cause: unknown) => setError(describeMediaError(cause, 'microphone')));
      }
      if (initialCameraEnabled) {
        await room.localParticipant
          .setCameraEnabled(
            true,
            buildCameraCaptureOptions(false),
            buildCameraPublishOptions(false),
          )
          .catch((cause: unknown) => setError(describeMediaError(cause, 'camera')));
      }

      // Speaker choice cannot be applied before there is a room to apply it to.
      const outputId = preferencesRef.current.audioOutputId;
      if (outputId) {
        await room.switchActiveDevice('audiooutput', outputId).catch(() => {
          // Firefox has no setSinkId; the UI already warns about this.
        });
      }

      setNeedsAudioUnlock(!room.canPlaybackAudio);
    } catch (cause) {
      // A refused token is an application error with a good message already; a failed
      // WebSocket is a connection error. Prefer the specific one.
      setError(
        cause instanceof ApiClientError
          ? { kind: 'connection', title: 'Could not join', message: cause.message, silent: false }
          : describeConnectionError(cause),
      );
      setStatus('failed');
    } finally {
      connectingRef.current = false;
    }
  }, [
    room,
    roomId,
    inviteCode,
    syncState,
    applySubscriptions,
    initialMicEnabled,
    initialCameraEnabled,
  ]);

  const disconnect = useCallback(async () => {
    if (!room) return;
    await room.disconnect();
    setStatus('disconnected');
  }, [room]);

  const unlockAudio = useCallback(async () => {
    if (!room) return;
    try {
      await room.startAudio();
      setNeedsAudioUnlock(false);
    } catch {
      setNeedsAudioUnlock(true);
    }
  }, [room]);

  /* ------------------------------------------------------- media controls */

  const setMicrophoneEnabled = useCallback(
    async (enabled: boolean) => {
      if (!room || room.state !== ConnectionState.Connected) return;

      setLocalState((current) => ({ ...current, pending: 'microphone' }));
      try {
        await room.localParticipant.setMicrophoneEnabled(
          enabled,
          {
            echoCancellation: preferencesRef.current.echoCancellation,
            noiseSuppression: preferencesRef.current.noiseSuppression,
            autoGainControl: true,
            ...(preferencesRef.current.audioInputId
              ? { deviceId: preferencesRef.current.audioInputId }
              : {}),
          },
          buildMicrophonePublishOptions(),
        );
        setError(null);
      } catch (cause) {
        setError(describeMediaError(cause, 'microphone'));
      } finally {
        setLocalState((current) => ({ ...current, pending: null }));
      }
    },
    [room],
  );

  const toggleMicrophone = useCallback(async () => {
    if (!room) return;
    await setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled);
  }, [room, setMicrophoneEnabled]);

  const setCameraEnabled = useCallback(
    async (enabled: boolean) => {
      if (!room || room.state !== ConnectionState.Connected) return;

      const isSharing = Boolean(
        room.localParticipant.getTrackPublication(Track.Source.ScreenShare),
      );

      setLocalState((current) => ({ ...current, pending: 'camera' }));
      try {
        await room.localParticipant.setCameraEnabled(
          enabled,
          {
            ...buildCameraCaptureOptions(isSharing),
            ...(preferencesRef.current.videoInputId
              ? { deviceId: preferencesRef.current.videoInputId }
              : {}),
          },
          buildCameraPublishOptions(isSharing),
        );
        setError(null);
      } catch (cause) {
        setError(describeMediaError(cause, 'camera'));
      } finally {
        setLocalState((current) => ({ ...current, pending: null }));
      }
    },
    [room],
  );

  const toggleCamera = useCallback(async () => {
    if (!room) return;
    await setCameraEnabled(!room.localParticipant.isCameraEnabled);
  }, [room, setCameraEnabled]);

  /* --------------------------------------------------------- screen share */

  const startScreenShare = useCallback(
    async (request: ScreenShareRequest) => {
      if (!room || room.state !== ConnectionState.Connected) return;

      setLocalState((current) => ({ ...current, pending: 'screen' }));

      try {
        // createScreenTracks + publishTrack rather than setScreenShareEnabled, because we
        // need DIFFERENT publish options for the video (high bitrate, SVC, maintain
        // resolution) and the audio (stereo, no DTX). setScreenShareEnabled applies one
        // set of options to both.
        const tracks = await room.localParticipant.createScreenTracks(
          buildScreenCaptureOptions({
            ...request,
            // Never ask for audio the browser cannot deliver — Chrome throws rather than
            // degrading if it is asked for audio it will not provide.
            withAudio: request.withAudio && capabilities.screenShareAudio,
          }),
        );

        for (const track of tracks) {
          const options =
            track.kind === Track.Kind.Audio
              ? buildScreenAudioPublishOptions()
              : buildScreenPublishOptions(request);
          await room.localParticipant.publishTrack(track as LocalTrack, options);
        }

        // Reset the adaptive controller to the rung the user just chose.
        const profile = getScreenShareProfile(request.quality);
        const controller = new AdaptiveQualityController(profile.startRung);
        controllerRef.current = controller;
        setAdaptive({
          rung: profile.startRung,
          label: rungAt(profile.startRung).label,
          reason: 'Starting',
          lastDirection: 'hold',
        });

        // Camera must shrink now that the uplink has a game on it (brief §11).
        if (room.localParticipant.isCameraEnabled) {
          await room.localParticipant
            .setCameraEnabled(
              true,
              buildCameraCaptureOptions(true),
              buildCameraPublishOptions(true),
            )
            .catch(() => {
              // Non-fatal: the share is what matters.
            });
        }

        setError(null);
        syncState();
        // Feature the share we just started — the user's intent is obvious.
        const publication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
        if (publication) setFeaturedShare(publication.trackSid);
      } catch (cause) {
        const described = describeMediaError(cause, 'screen');
        // Cancelling the picker is not an error worth showing.
        if (!described.silent) setError(described);
      } finally {
        setLocalState((current) => ({ ...current, pending: null }));
      }
    },
    [room, capabilities.screenShareAudio, syncState, setFeaturedShare],
  );

  const stopScreenShare = useCallback(async () => {
    if (!room) return;

    setLocalState((current) => ({ ...current, pending: 'screen' }));
    try {
      await room.localParticipant.setScreenShareEnabled(false);
      controllerRef.current = null;
      setAdaptive((current) => ({ ...current, reason: 'Not sharing', lastDirection: 'hold' }));

      // Give the camera its bandwidth back.
      if (room.localParticipant.isCameraEnabled) {
        await room.localParticipant
          .setCameraEnabled(
            true,
            buildCameraCaptureOptions(false),
            buildCameraPublishOptions(false),
          )
          .catch(() => {});
      }
      syncState();
    } finally {
      setLocalState((current) => ({ ...current, pending: null }));
    }
  }, [room, syncState]);

  const changeScreenShareQuality = useCallback(
    async (quality: ScreenShareQualityId, fps: FrameRateOption) => {
      if (!room) return;

      const publication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
      const track = publication?.track;
      if (!track || !(track instanceof LocalVideoTrack)) return;

      const profile = getScreenShareProfile(quality);
      const controller = controllerRef.current ?? new AdaptiveQualityController(profile.startRung);
      const decision = controller.setCeiling(profile.startRung, Date.now());
      controllerRef.current = controller;

      await applyRungToTrack(track, decision.rung);
      // The ladder rung encodes fps too, but an explicit user choice of 30 FPS should be
      // honoured even at a rung whose nominal rate is 60.
      if (fps === 30) {
        await track.mediaStreamTrack.applyConstraints({ frameRate: { max: 30 } }).catch(() => {});
      }

      setAdaptive({
        rung: decision.rung,
        label: decision.target.label,
        reason: 'Quality changed',
        lastDirection: 'hold',
      });
    },
    [room],
  );

  const setParticipantVolume = useCallback(
    (identity: string, volume: number) => {
      if (!room) return;
      const participant = room.remoteParticipants.get(identity);
      if (!participant) return;
      participant.setVolume(volume);
      participant.setVolume(volume, Track.Source.ScreenShareAudio);
      syncState();
    },
    [room, syncState],
  );

  const collectDebugStats = useCallback(async (): Promise<MediaStatsSnapshot | null> => {
    if (!room || room.state !== ConnectionState.Connected) return null;
    return collectStats(room, statsCursorRef.current);
  }, [room]);

  /* ------------------------------------------------------- event wiring */

  useEffect(() => {
    if (!room) return;

    const onStateChange = (state: ConnectionState) => {
      switch (state) {
        case ConnectionState.Connected:
          setStatus('connected');
          setError(null);
          break;
        case ConnectionState.Reconnecting:
          setStatus('reconnecting');
          break;
        case ConnectionState.Connecting:
          setStatus('connecting');
          break;
        case ConnectionState.Disconnected:
          setStatus((current) => (current === 'failed' ? current : 'disconnected'));
          break;
      }
      syncState();
    };

    const onDisconnected = (reason?: DisconnectReason) => {
      // Translate the few reasons a user can do something about.
      if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
        setError({
          kind: 'connection',
          title: 'Opened somewhere else',
          message: 'You joined this room in another tab or on another device.',
          silent: false,
        });
      } else if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
        setError({
          kind: 'connection',
          title: 'Removed from the room',
          message: 'A moderator removed you from this room.',
          silent: false,
        });
      } else if (reason === DisconnectReason.ROOM_DELETED) {
        setError({
          kind: 'connection',
          title: 'Room closed',
          message: 'This room was deleted by its owner.',
          silent: false,
        });
      } else if (reason === DisconnectReason.SERVER_SHUTDOWN) {
        setError({
          kind: 'connection',
          title: 'Server restarting',
          message: 'The media server went away. Reconnecting when it returns…',
          silent: false,
        });
      }
      setStatus('disconnected');
      syncState();
    };

    const onTracksChanged = () => {
      syncState();
      applySubscriptions();
    };

    const onAudioPlaybackChanged = () => {
      setNeedsAudioUnlock(!room.canPlaybackAudio);
    };

    const onLocalTrackUnpublished = () => {
      // Fires when the user hits the browser's own "Stop sharing" bar, which never goes
      // through our UI. Without this the app would think it was still sharing.
      syncState();
    };

    room
      .on(RoomEvent.ConnectionStateChanged, onStateChange)
      .on(RoomEvent.Disconnected, onDisconnected)
      .on(RoomEvent.ParticipantConnected, onTracksChanged)
      .on(RoomEvent.ParticipantDisconnected, onTracksChanged)
      .on(RoomEvent.TrackPublished, onTracksChanged)
      .on(RoomEvent.TrackUnpublished, onTracksChanged)
      .on(RoomEvent.TrackSubscribed, onTracksChanged)
      .on(RoomEvent.TrackUnsubscribed, onTracksChanged)
      .on(RoomEvent.TrackMuted, syncState)
      .on(RoomEvent.TrackUnmuted, syncState)
      .on(RoomEvent.LocalTrackPublished, onTracksChanged)
      .on(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished)
      .on(RoomEvent.ActiveSpeakersChanged, syncState)
      .on(RoomEvent.ConnectionQualityChanged, syncState)
      .on(RoomEvent.ParticipantMetadataChanged, syncState)
      .on(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackChanged);

    return () => {
      room
        .off(RoomEvent.ConnectionStateChanged, onStateChange)
        .off(RoomEvent.Disconnected, onDisconnected)
        .off(RoomEvent.ParticipantConnected, onTracksChanged)
        .off(RoomEvent.ParticipantDisconnected, onTracksChanged)
        .off(RoomEvent.TrackPublished, onTracksChanged)
        .off(RoomEvent.TrackUnpublished, onTracksChanged)
        .off(RoomEvent.TrackSubscribed, onTracksChanged)
        .off(RoomEvent.TrackUnsubscribed, onTracksChanged)
        .off(RoomEvent.TrackMuted, syncState)
        .off(RoomEvent.TrackUnmuted, syncState)
        .off(RoomEvent.LocalTrackPublished, onTracksChanged)
        .off(RoomEvent.LocalTrackUnpublished, onLocalTrackUnpublished)
        .off(RoomEvent.ActiveSpeakersChanged, syncState)
        .off(RoomEvent.ConnectionQualityChanged, syncState)
        .off(RoomEvent.ParticipantMetadataChanged, syncState)
        .off(RoomEvent.AudioPlaybackStatusChanged, onAudioPlaybackChanged);
    };
  }, [room, syncState, applySubscriptions]);

  /* --------------------------------------------- adaptive quality loop */

  useEffect(() => {
    if (status !== 'connected') return;

    const interval = window.setInterval(() => {
      void (async () => {
        const controller = controllerRef.current;
        if (!room || !controller) return;

        const publication = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
        const track = publication?.track;
        if (!track || !(track instanceof LocalVideoTrack)) return;

        const snapshot = await collectStats(room, statsCursorRef.current);
        const decision = controller.observe({
          timestampMs: snapshot.timestampMs,
          connectionQuality: snapshot.connectionQuality,
          packetLossRatio: snapshot.outboundPacketLossRatio,
          roundTripTimeMs: snapshot.outboundRoundTripTimeMs,
          qualityLimitationReason: snapshot.screenShareLimitationReason,
        });

        if (decision.changed) {
          await applyRungToTrack(track, decision.rung);
        }

        setAdaptive((current) =>
          // Only touch state when something actually differs, so a steady call does not
          // re-render every two seconds.
          current.rung === decision.rung && current.reason === decision.reason
            ? current
            : {
                rung: decision.rung,
                label: decision.target.label,
                reason: decision.reason,
                lastDirection: decision.direction,
              },
        );
      })();
    }, 2_000);

    return () => window.clearInterval(interval);
  }, [status, room]);

  /* ------------------------------------------------------ presence beat */

  useEffect(() => {
    if (status !== 'connected') return;

    const send = () => {
      void api.post(`/api/rooms/${roomId}/heartbeat`).catch(() => {
        // Presence is decoration; never surface a failure here.
      });
    };

    send();
    const interval = window.setInterval(send, (PRESENCE.keyTtlSeconds / 3) * 1_000);
    return () => window.clearInterval(interval);
  }, [status, roomId]);

  /* ------------------------------------------------------------ teardown */

  useEffect(() => {
    return () => {
      // Disconnect on unmount so navigating away releases the microphone immediately
      // rather than when the socket eventually times out.
      void room?.disconnect();
    };
  }, [room]);

  const value = useMemo<RoomContextValue>(
    () => ({
      room,
      status,
      error,
      participants,
      screenShares,
      featuredShareId,
      localState,
      capabilities,
      adaptive,
      needsAudioUnlock,
      maxParticipants,
      connect,
      disconnect,
      unlockAudio,
      setFeaturedShare,
      setMicrophoneEnabled,
      toggleMicrophone,
      setCameraEnabled,
      toggleCamera,
      startScreenShare,
      stopScreenShare,
      changeScreenShareQuality,
      setParticipantVolume,
      collectDebugStats,
    }),
    [
      room,
      status,
      error,
      participants,
      screenShares,
      featuredShareId,
      localState,
      capabilities,
      adaptive,
      needsAudioUnlock,
      maxParticipants,
      connect,
      disconnect,
      unlockAudio,
      setFeaturedShare,
      setMicrophoneEnabled,
      toggleMicrophone,
      setCameraEnabled,
      toggleCamera,
      startScreenShare,
      stopScreenShare,
      changeScreenShareQuality,
      setParticipantVolume,
      collectDebugStats,
    ],
  );

  return <RoomStateContext.Provider value={value}>{children}</RoomStateContext.Provider>;
}

export function useRoomState(): RoomContextValue {
  const context = useContext(RoomStateContext);
  if (!context) throw new Error('useRoomState must be used inside <RoomProvider>');
  return context;
}
