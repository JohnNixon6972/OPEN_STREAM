import type { Metadata } from 'next';
import Link from 'next/link';
import { Gamepad2, Users } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { AcceptInvite } from '@/components/room/accept-invite';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser } from '@/server/auth/current-user';
import { previewInvite } from '@/server/services/invite-service';

export const metadata: Metadata = { title: 'Invite' };
export const dynamic = 'force-dynamic';

/**
 * Invite landing page.
 *
 * Renders for signed-out visitors too — someone sent a link to a friend who has never
 * used this server, and bouncing them straight to a login form with no context is how
 * invites go unaccepted. The preview deliberately exposes only the room NAME and member
 * counts: not the room id, not the member list.
 */
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await getCurrentUser();
  const preview = await previewInvite(code, user?.id ?? null);

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-5 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_50%_60%_at_50%_0%,color-mix(in_oklch,var(--primary)_12%,transparent),transparent_70%)]"
      />

      <div className="relative w-full max-w-sm">
        <Link href="/" className="mb-8 flex justify-center">
          <Logo />
        </Link>

        {!preview.valid ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">This invite does not work</CardTitle>
              <CardDescription>{preview.reason}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="secondary" className="w-full">
                <Link href={user ? '/dashboard' : '/'}>
                  {user ? 'Go to your rooms' : 'Back to home'}
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <span className="mb-2 grid size-11 place-items-center rounded-lg bg-secondary">
                <Gamepad2 className="size-5 text-primary" aria-hidden />
              </span>
              <CardTitle className="text-xl">{preview.roomName}</CardTitle>
              <CardDescription>
                {user
                  ? preview.alreadyMember
                    ? 'You are already a member of this room.'
                    : 'You have been invited to this private room.'
                  : 'You have been invited to a private room. Sign in to join.'}
              </CardDescription>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge variant="outline" className="gap-1.5">
                  <Users className="size-3" aria-hidden />
                  {preview.memberCount} {preview.memberCount === 1 ? 'member' : 'members'}
                </Badge>
                {(preview.onlineCount ?? 0) > 0 && (
                  <Badge variant="live" className="gap-1.5">
                    <span className="size-1.5 animate-live-pulse rounded-full bg-live" />
                    {preview.onlineCount} here now
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {user ? (
                <AcceptInvite code={code} alreadyMember={preview.alreadyMember ?? false} />
              ) : (
                <>
                  <Button asChild className="w-full" size="lg">
                    <Link href={`/register?next=${encodeURIComponent(`/invite/${code}`)}`}>
                      Create an account
                    </Link>
                  </Button>
                  <Button asChild variant="secondary" className="w-full" size="lg">
                    <Link href={`/login?next=${encodeURIComponent(`/invite/${code}`)}`}>
                      I already have one
                    </Link>
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
