import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Gamepad2, Plus } from 'lucide-react';
import { AppHeader } from '@/components/dashboard/app-header';
import { CreateRoomDialog } from '@/components/dashboard/create-room-dialog';
import { RoomCard } from '@/components/dashboard/room-card';
import { Button } from '@/components/ui/button';
import { getCurrentUser } from '@/server/auth/current-user';
import { listRoomsForUser } from '@/server/services/room-service';
import { toAccountDto } from '@/server/services/user-service';
import { findUserById } from '@/server/services/user-service';

export const metadata: Metadata = { title: 'Your rooms' };

// Presence changes constantly, so this page must never be cached.
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const session = await getCurrentUser();
  // Middleware already redirected anyone without a cookie; this catches a cookie that
  // exists but is invalid, which middleware deliberately cannot detect.
  if (!session) redirect('/login?next=%2Fdashboard');

  const [user, rooms] = await Promise.all([findUserById(session.id), listRoomsForUser(session.id)]);
  if (!user) redirect('/login');

  const owned = rooms.filter((room) => room.isOwner);
  const joined = rooms.filter((room) => !room.isOwner);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader user={toAccountDto(user)} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Your rooms</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {rooms.length === 0
                ? 'Create a room, send a link, and you are in.'
                : `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} · most recent first`}
            </p>
          </div>
          <CreateRoomDialog />
        </div>

        {rooms.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-10">
            {owned.length > 0 && <Section title="Rooms you own" rooms={owned} />}
            {joined.length > 0 && <Section title="Rooms you joined" rooms={joined} />}
          </div>
        )}
      </main>
    </div>
  );
}

function Section({
  title,
  rooms,
}: {
  title: string;
  rooms: Awaited<ReturnType<typeof listRoomsForUser>>;
}) {
  return (
    <section>
      <h2 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">
        {title}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {rooms.map((room) => (
          <RoomCard key={room.id} room={room} />
        ))}
      </div>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-5 rounded-xl border border-dashed border-border px-6 py-20 text-center">
      <span className="grid size-12 place-items-center rounded-xl bg-secondary">
        <Gamepad2 className="size-6 text-primary" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <h2 className="font-medium">No rooms yet</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          A room is where you and your friends talk and share screens. Make one, generate an invite
          link, and send it over.
        </p>
      </div>
      <CreateRoomDialog
        trigger={
          <Button size="lg">
            <Plus /> Create your first room
          </Button>
        }
      />
    </div>
  );
}
