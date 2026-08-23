'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { Check, Copy, Link2, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { INVITE } from '@gameroom/config';
import { api, ApiClientError } from '@/lib/api-client';
import { formatExpiry } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type { InviteDto } from '@/types/api';

/**
 * Invite management (brief §7).
 *
 * Invites are bearer credentials: whoever holds the link can join. So the UI makes the
 * two controls that limit the blast radius — expiry and use count — first-class rather
 * than hiding them behind "advanced", and revoking is one click from the list.
 */

const EXPIRY_OPTIONS = [
  { value: '1', label: '1 hour' },
  { value: '24', label: '1 day' },
  { value: '168', label: '1 week' },
  { value: '720', label: '30 days' },
  { value: 'never', label: 'Never' },
];

const USE_OPTIONS = [
  { value: '1', label: 'Once' },
  { value: '5', label: '5 people' },
  { value: '25', label: '25 people' },
  { value: 'unlimited', label: 'Unlimited' },
];

export function InviteDialog({
  roomId,
  open,
  onOpenChange,
}: {
  roomId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [invites, setInvites] = useState<InviteDto[] | null>(null);
  const [expiry, setExpiry] = useState('168');
  const [uses, setUses] = useState('25');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const load = useCallback(() => {
    void api
      .get<InviteDto[]>(`/api/rooms/${roomId}/invites`)
      .then(setInvites)
      .catch(() => setInvites([]));
  }, [roomId]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  function create() {
    startTransition(async () => {
      try {
        const invite = await api.post<InviteDto>(`/api/rooms/${roomId}/invites`, {
          expiresInHours: expiry === 'never' ? null : Number(expiry),
          maxUses: uses === 'unlimited' ? null : Number(uses),
        });
        setInvites((current) => [invite, ...(current ?? [])]);
        await copy(invite);
      } catch (cause) {
        toast.error(
          cause instanceof ApiClientError ? cause.message : 'Could not create an invite.',
        );
      }
    });
  }

  async function copy(invite: InviteDto) {
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopiedId(invite.id);
      toast.success('Invite link copied');
      window.setTimeout(() => setCopiedId(null), 2_000);
    } catch {
      // Clipboard access can be denied (insecure context, permissions policy). Show the
      // link so the user can select it manually rather than failing silently.
      toast.info('Copy the link manually', { description: invite.url });
    }
  }

  function revoke(invite: InviteDto) {
    startTransition(async () => {
      try {
        await api.delete(`/api/rooms/${roomId}/invites/${invite.id}`);
        setInvites((current) => current?.filter((item) => item.id !== invite.id) ?? null);
        toast.success('Invite revoked');
      } catch (cause) {
        toast.error(
          cause instanceof ApiClientError ? cause.message : 'Could not revoke that invite.',
        );
      }
    });
  }

  const active = invites?.filter((invite) => invite.isActive) ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite people</DialogTitle>
          <DialogDescription>
            Anyone with the link can join this room. They still need an account.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="invite-expiry">Expires</Label>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger id="invite-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="invite-uses">Usable by</Label>
              <Select value={uses} onValueChange={setUses}>
                <SelectTrigger id="invite-uses">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {USE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            onClick={create}
            disabled={isPending || active.length >= INVITE.maxActivePerRoom}
            className="w-full"
          >
            {isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            Create invite link
          </Button>

          {active.length >= INVITE.maxActivePerRoom && (
            <p className="text-xs text-live">
              This room already has {INVITE.maxActivePerRoom} active invites. Revoke one first.
            </p>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
              Active links
            </h3>

            {invites === null ? (
              <div className="space-y-2">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : active.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                No active invite links. Create one above.
              </p>
            ) : (
              <ul className="space-y-2">
                {active.map((invite) => (
                  <li
                    key={invite.id}
                    className="flex items-center gap-2 rounded-lg border border-border bg-card p-2.5"
                  >
                    <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <Input
                        readOnly
                        value={invite.url}
                        onFocus={(event) => event.currentTarget.select()}
                        className="h-7 border-0 bg-transparent px-0 font-mono text-xs shadow-none focus-visible:ring-0"
                        aria-label="Invite link"
                      />
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">
                          {formatExpiry(invite.expiresAt)}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {invite.maxUses === null
                            ? `${invite.useCount} used`
                            : `${invite.useCount}/${invite.maxUses} used`}
                        </Badge>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 shrink-0"
                      onClick={() => void copy(invite)}
                      aria-label="Copy invite link"
                    >
                      {copiedId === invite.id ? <Check className="text-primary" /> : <Copy />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 shrink-0 text-destructive hover:text-destructive"
                      onClick={() => revoke(invite)}
                      disabled={isPending}
                      aria-label="Revoke invite"
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
