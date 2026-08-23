import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AppHeader } from '@/components/dashboard/app-header';
import { AccountSettings } from '@/components/settings/account-settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser } from '@/server/auth/current-user';
import { findUserById, toAccountDto } from '@/server/services/user-service';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await getCurrentUser();
  if (!session) redirect('/login?next=%2Fsettings');

  const user = await findUserById(session.id);
  if (!user) redirect('/login');
  const account = toAccountDto(user);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader user={account} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8">
        <div className="mb-6 flex items-center gap-3">
          <Button asChild variant="ghost" size="icon">
            <Link href="/dashboard" aria-label="Back to rooms">
              <ArrowLeft />
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Account</CardTitle>
              <CardDescription>Shown to everyone in your rooms.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Detail label="Username" value={account.username} />
              <Detail label="Email" value={account.email} />
              <Detail
                label="Member since"
                value={new Date(account.createdAt).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              />
            </CardContent>
          </Card>

          <AccountSettings />
        </div>
      </main>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{label}</p>
      <p className="truncate text-sm">{value}</p>
    </div>
  );
}
