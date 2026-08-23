import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { RoomExperience } from '@/components/room/room-experience';
import { getCurrentUser } from '@/server/auth/current-user';
import { getRoomDetail } from '@/server/services/room-service';
import { isApiError } from '@/server/api/errors';

export const metadata: Metadata = { title: 'Room' };

// Room state (who is here, who is sharing) changes second to second.
export const dynamic = 'force-dynamic';

interface RoomPageProps {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function RoomPage({ params, searchParams }: RoomPageProps) {
  const { roomId } = await params;
  const query = await searchParams;

  const session = await getCurrentUser();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/room/${roomId}`)}`);

  let detail;
  try {
    // Authoritative membership check. Middleware only saw that a cookie existed.
    detail = await getRoomDetail(roomId, session.id);
  } catch (error) {
    if (isApiError(error) && error.code === 'forbidden') {
      // Banned. Distinct from "does not exist" because the user needs to know why they
      // cannot get in — silently 404ing someone who was kicked is baffling.
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">You cannot join this room</h1>
          <p className="max-w-sm text-sm text-muted-foreground">{error.message}</p>
        </main>
      );
    }
    // Everything else — missing room, not a member — is a 404 so room ids cannot be probed.
    notFound();
  }

  const inviteCode = typeof query.invite === 'string' ? query.invite : undefined;

  return <RoomExperience detail={detail} username={session.username} inviteCode={inviteCode} />;
}
