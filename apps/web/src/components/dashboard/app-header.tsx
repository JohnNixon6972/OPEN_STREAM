import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { UserMenu } from '@/components/dashboard/user-menu';
import type { AccountDto } from '@/types/api';

export function AppHeader({ user }: { user: AccountDto }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-5">
        <Link href="/dashboard" className="transition-opacity hover:opacity-80">
          <Logo />
        </Link>
        <UserMenu user={user} />
      </div>
    </header>
  );
}
