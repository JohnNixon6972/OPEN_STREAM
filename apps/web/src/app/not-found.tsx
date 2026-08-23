import Link from 'next/link';
import { Ghost } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Ghost className="size-10 text-muted-foreground" aria-hidden />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Nothing here</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          This page does not exist, or it is a private room you do not have access to.
        </p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Back to your rooms</Link>
      </Button>
    </main>
  );
}
