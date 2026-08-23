'use client';

import { useState, useTransition } from 'react';
import {
  Crown,
  Mic,
  MicOff,
  MonitorPlay,
  MoreVertical,
  ShieldBan,
  UserMinus,
  Video,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiClientError } from '@/lib/api-client';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRoomState } from '@/media/room-context';
import { usePreferences } from '@/hooks/use-preferences';
import type { ParticipantView } from '@/media/types';
import type { RoomDetailDto } from '@/types/api';

/**
 * The participant sidebar.
 *
 * Three states are encoded per person and they are deliberately distinct at a glance:
 * SPEAKING (an animated ring on the avatar), MUTED (a struck-through mic in the
 * destructive colour) and SHARING (an amber LIVE pill). Someone scanning the list should
 * be able to answer "who is talking" and "who is sharing" without reading names.
 */

interface ParticipantListProps {
  detail: RoomDetailDto;
  onWatch: (shareId: string) => void;
}

export function ParticipantList({ detail, onWatch }: ParticipantListProps) {
  const { participants, screenShares } = useRoomState();

  // Members who exist in the database but are not currently connected. Showing them
  // greyed-out makes "who is in this room at all" answerable without opening settings.
  const connected = new Set(participants.map((view) => view.identity));
  const offline = detail.members.filter((member) => !connected.has(member.user.id));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          In the room — {participants.length}
        </h2>
      </div>

      <div className="scrollbar-slim flex-1 overflow-y-auto px-2 pb-3">
        <ul className="space-y-0.5">
          {participants.map((participant) => (
            <ParticipantRow
              key={participant.identity}
              participant={participant}
              detail={detail}
              share={screenShares.find((item) => item.participantIdentity === participant.identity)}
              onWatch={onWatch}
            />
          ))}
        </ul>

        {offline.length > 0 && (
          <>
            <h3 className="px-2 pt-4 pb-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
              Not here — {offline.length}
            </h3>
            <ul className="space-y-0.5">
              {offline.map((member) => (
                <li
                  key={member.id}
                  className="flex items-center gap-2.5 rounded-md px-2 py-1.5 opacity-45"
                >
                  <Avatar className="size-7">
                    {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt="" />}
                    <AvatarFallback>{initials(member.user.username)}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm">{member.user.username}</span>
                  {member.role === 'OWNER' && (
                    <Crown className="size-3.5 shrink-0 text-muted-foreground" aria-label="Owner" />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

interface ParticipantRowProps {
  participant: ParticipantView;
  detail: RoomDetailDto;
  share: { id: string } | undefined;
  onWatch: (shareId: string) => void;
}

function ParticipantRow({ participant, detail, share, onWatch }: ParticipantRowProps) {
  const { setParticipantVolume } = useRoomState();
  const { preferences, update } = usePreferences();
  const [isPending, startTransition] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);

  const member = detail.members.find((entry) => entry.user.id === participant.identity);
  const isOwner = member?.role === 'OWNER';
  const canManage = detail.canModerate && !participant.isLocal && !isOwner;

  function remove(ban: boolean) {
    startTransition(async () => {
      try {
        await api.delete(`/api/rooms/${detail.id}/members/${participant.identity}`, { ban });
        toast.success(`${participant.name} was ${ban ? 'banned' : 'removed'}`);
      } catch (cause) {
        toast.error(
          cause instanceof ApiClientError ? cause.message : 'Could not remove that person.',
        );
      }
    });
  }

  function onVolumeChange(next: number) {
    setParticipantVolume(participant.identity, next);
    update({
      participantVolumes: { ...preferences.participantVolumes, [participant.identity]: next },
    });
  }

  return (
    <li
      className={cn(
        'group flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-raised',
        menuOpen && 'bg-surface-raised',
      )}
    >
      <div className="relative shrink-0">
        <Avatar
          className={cn(
            'size-7 ring-offset-2 ring-offset-surface transition-shadow',
            participant.isSpeaking && 'animate-speaking ring-2 ring-primary',
          )}
        >
          {participant.avatarUrl && <AvatarImage src={participant.avatarUrl} alt="" />}
          <AvatarFallback>{initials(participant.name)}</AvatarFallback>
        </Avatar>
      </div>

      <span className="min-w-0 flex-1 truncate text-sm">
        {participant.name}
        {participant.isLocal && <span className="text-muted-foreground"> (you)</span>}
      </span>

      <span className="flex shrink-0 items-center gap-1.5">
        {share && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onWatch(share.id)}
                className="rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
              >
                <Badge variant="live" className="gap-1">
                  <MonitorPlay className="size-3" aria-hidden />
                  LIVE
                </Badge>
              </button>
            </TooltipTrigger>
            <TooltipContent>Watch this screen</TooltipContent>
          </Tooltip>
        )}

        {participant.cameraEnabled && (
          <Video className="size-3.5 text-muted-foreground" aria-label="Camera on" />
        )}

        {participant.micPublished && participant.micEnabled ? (
          <Mic className="size-3.5 text-muted-foreground" aria-label="Microphone on" />
        ) : (
          <MicOff className="size-3.5 text-destructive/80" aria-label="Muted" />
        )}

        {isOwner && <Crown className="size-3.5 text-live" aria-label="Room owner" />}
      </span>

      {!participant.isLocal && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
              aria-label={`Options for ${participant.name}`}
            >
              <MoreVertical className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="flex items-center gap-2 text-foreground">
              <Volume2 className="size-3.5" aria-hidden /> Volume
            </DropdownMenuLabel>
            <div
              className="px-2 pt-1 pb-3"
              // The slider lives inside the menu; without this the menu closes on the
              // first pointer-down and the drag never starts.
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Slider
                value={[participant.volume]}
                min={0}
                max={2}
                step={0.05}
                onValueChange={([next]) => onVolumeChange(next ?? 1)}
                aria-label={`Volume for ${participant.name}`}
              />
              <p className="mt-1.5 text-right text-xs text-muted-foreground tabular-nums">
                {Math.round(participant.volume * 100)}%
              </p>
            </div>

            {canManage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={isPending}
                  onSelect={() => remove(false)}
                >
                  <UserMinus /> Remove from room
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={isPending}
                  onSelect={() => remove(true)}
                >
                  <ShieldBan /> Remove and ban
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
