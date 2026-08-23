'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ROOM } from '@gameroom/config';
import { api, ApiClientError } from '@/lib/api-client';
import { createRoomSchema } from '@/lib/schemas';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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

const CAPACITY_OPTIONS = [2, 4, 6, 8, 10, 12, 16, 20].filter(
  (value) => value >= ROOM.maxParticipantsFloor && value <= ROOM.maxParticipantsCeiling,
);

export function CreateRoomDialog({ trigger }: { trigger?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState(String(ROOM.defaultMaxParticipants));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const parsed = createRoomSchema.safeParse({ name, maxParticipants: Number(capacity) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the room name.');
      return;
    }

    startTransition(async () => {
      try {
        const room = await api.post<{ id: string; name: string }>('/api/rooms', parsed.data);
        toast.success(`"${room.name}" is ready`);
        setOpen(false);
        setName('');
        router.push(`/room/${room.id}`);
      } catch (cause) {
        setError(cause instanceof ApiClientError ? cause.message : 'Could not create the room.');
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> New room
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create a room</DialogTitle>
          <DialogDescription>
            Private by default. Nobody can find it — you decide who gets a link.
          </DialogDescription>
        </DialogHeader>

        {/* method="post" so a pre-hydration submit cannot serialise the room name into
            the URL. See auth-form.tsx for the full reasoning. */}
        <form onSubmit={submit} method="post" className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="room-name">Room name</Label>
            <Input
              id="room-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Friday Gaming"
              maxLength={ROOM.nameMaxLength}
              autoFocus
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="room-capacity">Maximum people</Label>
            <Select value={capacity} onValueChange={setCapacity}>
              <SelectTrigger id="room-capacity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CAPACITY_OPTIONS.map((value) => (
                  <SelectItem key={value} value={String(value)}>
                    {value} people
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Voice stays comfortable up to about 20. Screen sharing is limited by your upload, not
              by this number.
            </p>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" />}
              Create room
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
