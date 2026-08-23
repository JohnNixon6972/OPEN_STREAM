'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';

/**
 * Redeems an invite and walks into the room.
 *
 * The redeem is a POST, not a side effect of loading the page: a GET that consumes a
 * limited-use invite would be burned by every link preview crawler and every browser
 * prefetch.
 */
export function AcceptInvite({ code, alreadyMember }: { code: string; alreadyMember: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function join() {
    startTransition(async () => {
      try {
        const result = await api.post<{ roomId: string; roomName: string; alreadyMember: boolean }>(
          `/api/invites/${code}`,
        );
        router.replace(`/room/${result.roomId}`);
      } catch (cause) {
        toast.error(cause instanceof ApiClientError ? cause.message : 'Could not join that room.');
      }
    });
  }

  return (
    <Button className="w-full" size="lg" onClick={join} disabled={isPending}>
      {isPending && <Loader2 className="animate-spin" />}
      {alreadyMember ? 'Open the room' : 'Join room'}
    </Button>
  );
}
