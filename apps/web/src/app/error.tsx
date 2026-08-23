'use client';

import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Top-level error boundary. Deliberately shows no stack trace or error message from the
 * server — brief §28. The digest is enough to correlate with a server log line.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled UI error', error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <AlertTriangle className="size-10 text-destructive" aria-hidden />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Something broke</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          That is our fault, not yours. Try again — if it keeps happening, check the server logs.
        </p>
        {error.digest && (
          <p className="font-mono text-xs text-muted-foreground/70">Reference: {error.digest}</p>
        )}
      </div>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
