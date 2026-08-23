'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, Link2, Loader2, Settings2, Volume2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/brand/logo';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useRoomState } from '@/media/room-context';
import { usePreferences } from '@/hooks/use-preferences';
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts';
import { usePushToTalk } from '@/hooks/use-push-to-talk';
import type { RoomDetailDto } from '@/types/api';
import { ConnectionBadge } from './connection-badge';
import { ControlBar } from './control-bar';
import { DebugPanel } from './debug-panel';
import { InviteDialog } from './invite-dialog';
import { ParticipantList } from './participant-list';
import { RoomAudioRenderer } from './room-audio';
import { SettingsDialog } from './settings-dialog';
import { ShareDialog } from './share-dialog';
import { Stage } from './stage';

/**
 * The room, once connected.
 *
 * Layout is a fixed-height app shell (`h-dvh`, no page scroll) because the stage must
 * never be pushed off screen by a long participant list — the video is the product. The
 * sidebar collapses below `lg` and becomes an overlay, which is what makes the room
 * usable on a phone without a separate mobile build.
 */
export function RoomShell({ detail }: { detail: RoomDetailDto }) {
  const router = useRouter();
  const {
    status,
    error,
    participants,
    localState,
    needsAudioUnlock,
    unlockAudio,
    disconnect,
    setMicrophoneEnabled,
    toggleMicrophone,
    toggleCamera,
    stopScreenShare,
    setFeaturedShare,
  } = useRoomState();
  const { preferences, update } = usePreferences();

  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(preferences.debugPanelEnabled);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Media errors surface as toasts rather than inline: they are transient events, and the
  // user is usually looking at the video, not the chrome.
  useEffect(() => {
    if (error && !error.silent) {
      toast.error(error.title, { description: error.message });
    }
  }, [error]);

  useKeyboardShortcuts({
    onToggleMic: () => {
      if (!preferences.pushToTalk) void toggleMicrophone();
    },
    onToggleCamera: () => void toggleCamera(),
    onToggleScreenShare: () => {
      if (localState.screenSharing) void stopScreenShare();
      else setShareOpen(true);
    },
    onStopScreenShare: () => {
      if (localState.screenSharing) void stopScreenShare();
    },
    onToggleDebug: () => setDebugOpen((value) => !value),
  });

  usePushToTalk({
    enabled: preferences.pushToTalk && status === 'connected',
    key: preferences.pushToTalkKey,
    onPress: () => void setMicrophoneEnabled(true),
    onRelease: () => void setMicrophoneEnabled(false),
  });

  // With push-to-talk on, the microphone must START muted — otherwise enabling the
  // setting mid-call would leave it open until the first key press and release.
  useEffect(() => {
    if (preferences.pushToTalk && status === 'connected' && localState.micEnabled) {
      void setMicrophoneEnabled(false);
    }
    // Intentionally only reacts to the setting itself flipping, not to every mic change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferences.pushToTalk, status]);

  async function leave() {
    setLeaving(true);
    await disconnect();
    router.push('/dashboard');
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      {/* Audio is mounted once at the top so it survives every layout change. */}
      <RoomAudioRenderer />

      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/dashboard" className="shrink-0 transition-opacity hover:opacity-80">
            <Logo showText={false} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm leading-tight font-medium">{detail.name}</h1>
            <ConnectionBadge
              quality={participants.find((view) => view.isLocal)?.connectionQuality ?? 'unknown'}
              status={status}
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {detail.isOwner && (
            <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
              <Link2 /> <span className="hidden sm:inline">Invite</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            onClick={() => setDebugOpen((value) => !value)}
            aria-label="Toggle developer diagnostics"
            aria-pressed={debugOpen}
          >
            <Settings2 />
          </Button>
        </div>
      </header>

      {/* Body */}
      <div className="relative flex min-h-0 flex-1">
        {/* Sidebar — persistent on desktop, overlay on small screens */}
        <aside
          className={cn(
            'z-20 w-64 shrink-0 border-r border-border bg-surface',
            'max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:shadow-2xl max-lg:transition-transform',
            sidebarOpen ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full',
          )}
        >
          <div className="flex items-center justify-end px-2 pt-2 lg:hidden">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close participants"
            >
              <X />
            </Button>
          </div>
          <ParticipantList
            detail={detail}
            onWatch={(id) => {
              setFeaturedShare(id);
              setSidebarOpen(false);
            }}
          />
        </aside>

        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close participant list"
            className="absolute inset-0 z-10 bg-black/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Stage */}
        <main className="relative min-w-0 flex-1">
          {status === 'connecting' && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-background/80 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="size-6 animate-spin text-primary" aria-hidden />
                <p className="text-sm text-muted-foreground">Connecting to the room…</p>
              </div>
            </div>
          )}

          {(status === 'failed' || status === 'disconnected') && !leaving && (
            <div className="absolute inset-0 z-10 grid place-items-center bg-background/90 p-6 backdrop-blur-sm">
              <Alert variant="destructive" className="max-w-md">
                <AlertTriangle />
                <AlertTitle>{error?.title ?? 'Disconnected'}</AlertTitle>
                <AlertDescription>
                  <p>{error?.message ?? 'You are no longer connected to this room.'}</p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => window.location.reload()}>
                      Reconnect
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => router.push('/dashboard')}>
                      Back to rooms
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            </div>
          )}

          <Stage onStartShare={() => setShareOpen(true)} />
          <DebugPanel open={debugOpen} onClose={() => setDebugOpen(false)} />

          {/* Autoplay policy: browsers refuse to play audio until a gesture. Without this
              prompt a user joins to total silence and assumes the app is broken. */}
          {needsAudioUnlock && (
            <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center px-4">
              <Button onClick={() => void unlockAudio()} className="shadow-2xl">
                <Volume2 /> Click to enable audio
              </Button>
            </div>
          )}
        </main>
      </div>

      <ControlBar
        onOpenShare={() => setShareOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onLeave={() => void leave()}
        onToggleParticipants={() => setSidebarOpen((value) => !value)}
        participantCount={participants.length}
      />

      <ShareDialog open={shareOpen} onOpenChange={setShareOpen} />
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={(next) => {
          setSettingsOpen(next);
          // The settings dialog owns the debug toggle preference; mirror it on close.
          if (!next) setDebugOpen(preferences.debugPanelEnabled);
        }}
      />
      <InviteDialog roomId={detail.id} open={inviteOpen} onOpenChange={setInviteOpen} />

      {/* Keeps the preference in sync when the panel is toggled by keyboard. */}
      <DebugPreferenceSync
        open={debugOpen}
        onPersist={(value) => update({ debugPanelEnabled: value })}
      />
    </div>
  );
}

/**
 * Persists the debug-panel toggle without turning every keystroke into a localStorage
 * write during render.
 */
function DebugPreferenceSync({
  open,
  onPersist,
}: {
  open: boolean;
  onPersist: (value: boolean) => void;
}) {
  useEffect(() => {
    onPersist(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return null;
}
