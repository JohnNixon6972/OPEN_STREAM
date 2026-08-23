'use client';

import {
  Camera,
  CameraOff,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  Settings,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRoomState } from '@/media/room-context';
import { usePreferences } from '@/hooks/use-preferences';

/**
 * The bottom control bar.
 *
 * Colour carries the state, not just the icon: an ACTIVE control is filled mint, an
 * inactive one is neutral, and a muted microphone is filled red. The red is important —
 * "my mic is off" is the single most consequential state in a voice app and must be
 * unmistakable from across the room, not a subtle icon difference.
 *
 * Screen share is the widest button because it is the primary action of this product.
 */

interface ControlBarProps {
  onOpenShare: () => void;
  onOpenSettings: () => void;
  onLeave: () => void;
  onToggleParticipants: () => void;
  participantCount: number;
}

export function ControlBar({
  onOpenShare,
  onOpenSettings,
  onLeave,
  onToggleParticipants,
  participantCount,
}: ControlBarProps) {
  const { localState, toggleMicrophone, toggleCamera, stopScreenShare, capabilities } =
    useRoomState();
  const { preferences } = usePreferences();

  const pushToTalk = preferences.pushToTalk;

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-surface px-3 py-2.5">
      {/* Left: participants toggle (mobile-relevant) */}
      <div className="flex flex-1 items-center justify-start">
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggleParticipants}
          className="lg:hidden"
          aria-label="Toggle participant list"
        >
          <Users />
          <span className="tabular-nums">{participantCount}</span>
        </Button>
      </div>

      {/* Centre: media controls */}
      <div className="flex items-center gap-2">
        <ControlButton
          label={
            pushToTalk
              ? `Push to talk — hold ${preferences.pushToTalkKey === 'Space' ? 'Space' : preferences.pushToTalkKey}`
              : localState.micEnabled
                ? 'Mute microphone (M)'
                : 'Unmute microphone (M)'
          }
          active={localState.micEnabled}
          danger={!localState.micEnabled}
          pending={localState.pending === 'microphone'}
          onClick={toggleMicrophone}
          disabled={pushToTalk}
        >
          {localState.micEnabled ? <Mic /> : <MicOff />}
        </ControlButton>

        <ControlButton
          label={localState.cameraEnabled ? 'Turn camera off (V)' : 'Turn camera on (V)'}
          active={localState.cameraEnabled}
          pending={localState.pending === 'camera'}
          onClick={toggleCamera}
        >
          {localState.cameraEnabled ? <Camera /> : <CameraOff />}
        </ControlButton>

        {localState.screenSharing ? (
          <Button
            variant="controlDanger"
            className="h-11 gap-2 rounded-full px-5"
            onClick={() => void stopScreenShare()}
            disabled={localState.pending === 'screen'}
          >
            {localState.pending === 'screen' ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <MonitorX className="size-5" />
            )}
            <span className="hidden sm:inline">Stop sharing</span>
          </Button>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  variant="control"
                  className="h-11 gap-2 rounded-full px-5"
                  onClick={onOpenShare}
                  disabled={!capabilities.screenShare || localState.pending === 'screen'}
                >
                  {localState.pending === 'screen' ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <MonitorUp className="size-5" />
                  )}
                  <span className="hidden sm:inline">Share screen</span>
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {capabilities.screenShare
                ? 'Share your screen (S)'
                : capabilities.isMobile
                  ? 'Mobile browsers cannot share a screen'
                  : 'This browser cannot share a screen'}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Right: session controls */}
      <div className="flex flex-1 items-center justify-end gap-2">
        <ControlButton label="Settings" onClick={onOpenSettings}>
          <Settings />
        </ControlButton>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="destructive"
              className="h-11 gap-2 rounded-full px-4"
              onClick={onLeave}
              aria-label="Leave room"
            >
              <LogOut className="size-5" />
              <span className="hidden md:inline">Leave</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Leave the room</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

function ControlButton({
  label,
  active = false,
  danger = false,
  pending = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  pending?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Wrapped: a disabled button never fires pointer events, so the tooltip that
            explains WHY it is disabled would never appear. */}
        <span>
          <Button
            variant={danger ? 'controlDanger' : active ? 'controlActive' : 'control'}
            size="control"
            onClick={onClick}
            disabled={disabled || pending}
            aria-label={label}
            aria-pressed={active}
            className={cn(pending && 'pointer-events-none')}
          >
            {pending ? <Loader2 className="animate-spin" /> : children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
