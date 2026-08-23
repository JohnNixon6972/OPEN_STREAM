'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Crown, Gamepad2, Loader2, LogOut, MoreVertical, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiClientError } from '@/lib/api-client';
import { formatRelativeTime } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { RoomSummaryDto } from '@/types/api';

export function RoomCard({ room }: { room: RoomSummaryDto }) {
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  const isLive = room.onlineCount > 0;

  function destroy() {
    startTransition(async () => {
      try {
        await api.delete(`/api/rooms/${room.id}`);
        toast.success(`"${room.name}" deleted`);
        setConfirmDelete(false);
        router.refresh();
      } catch (cause) {
        toast.error(cause instanceof ApiClientError ? cause.message : 'Could not delete the room.');
      }
    });
  }

  function leave() {
    startTransition(async () => {
      try {
        await api.post(`/api/rooms/${room.id}/leave`);
        toast.success(`Left "${room.name}"`);
        router.refresh();
      } catch (cause) {
        toast.error(cause instanceof ApiClientError ? cause.message : 'Could not leave the room.');
      }
    });
  }

  return (
    <>
      <div className="group relative flex flex-col gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/40 hover:bg-surface-raised">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary">
              <Gamepad2 className="size-5 text-primary" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 className="truncate leading-tight font-medium">{room.name}</h3>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Users className="size-3" aria-hidden />
                {room.memberCount} {room.memberCount === 1 ? 'member' : 'members'}
                <span aria-hidden>·</span>
                {formatRelativeTime(room.lastSeenAt)}
              </p>
            </div>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={`Options for ${room.name}`}
              >
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {room.isOwner ? (
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                  <Trash2 /> Delete room
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onSelect={leave}>
                  <LogOut /> Leave room
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {isLive ? (
              <Badge variant="live" className="gap-1.5">
                <span className="size-1.5 animate-live-pulse rounded-full bg-live" />
                {room.onlineCount} in the room
              </Badge>
            ) : (
              <Badge variant="outline">Empty</Badge>
            )}
            {room.isOwner && (
              <Badge variant="secondary" className="gap-1">
                <Crown className="size-3" aria-hidden /> Owner
              </Badge>
            )}
          </div>

          <Button asChild size="sm" variant={isLive ? 'default' : 'secondary'}>
            <Link href={`/room/${room.id}`}>Join</Link>
          </Button>
        </div>
      </div>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{room.name}&rdquo;?</DialogTitle>
            <DialogDescription>
              Everyone is disconnected immediately and every invite link stops working. This cannot
              be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={destroy} disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" />}
              Delete room
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
