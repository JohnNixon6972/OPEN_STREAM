'use client';

import { useState } from 'react';
import { RoomProvider, useRoomState } from '@/media/room-context';
import type { RoomDetailDto } from '@/types/api';
import { PreJoin } from './pre-join';
import { RoomShell } from './room-shell';

/**
 * Owns the pre-join → connected transition.
 *
 * RoomProvider is mounted only AFTER the user presses Join, which matters: mounting it
 * earlier would create the LiveKit Room and, more importantly, would let a stray effect
 * acquire the microphone before the user has decided anything. The device choices made on
 * the pre-join screen are passed in as the provider's initial state.
 */
export function RoomExperience({
  detail,
  username,
  inviteCode,
}: {
  detail: RoomDetailDto;
  username: string;
  inviteCode?: string | undefined;
}) {
  const [joinOptions, setJoinOptions] = useState<{
    micEnabled: boolean;
    cameraEnabled: boolean;
  } | null>(null);

  if (!joinOptions) {
    return (
      <PreJoin
        roomName={detail.name}
        memberCount={detail.members.length}
        onlineCount={detail.onlineCount}
        username={username}
        joining={false}
        onJoin={setJoinOptions}
      />
    );
  }

  return (
    <RoomProvider
      roomId={detail.id}
      localUsername={username}
      inviteCode={inviteCode}
      initialMicEnabled={joinOptions.micEnabled}
      initialCameraEnabled={joinOptions.cameraEnabled}
    >
      <AutoConnect />
      <RoomShell detail={detail} />
    </RoomProvider>
  );
}

/**
 * Kicks off the connection once, on mount.
 *
 * A separate component so that calling `connect()` happens inside the provider's tree and
 * cannot race the provider's own setup effect.
 */
function AutoConnect() {
  const { connect, status } = useRoomState();
  const [started, setStarted] = useState(false);

  if (!started && status === 'idle') {
    setStarted(true);
    void connect();
  }

  return null;
}
