'use client';

import { Toaster as SonnerToaster } from 'sonner';

/**
 * Toast host. Colours come from our CSS variables rather than sonner's own theme so a
 * toast looks like the rest of the app in both light and dark.
 */
export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-center"
      closeButton
      toastOptions={{
        classNames: {
          toast:
            'group rounded-lg border border-border bg-popover text-popover-foreground shadow-xl',
          description: 'text-muted-foreground',
          actionButton: 'bg-primary text-primary-foreground',
          cancelButton: 'bg-secondary text-secondary-foreground',
          error: 'border-destructive/40',
          success: 'border-primary/40',
        },
      }}
    />
  );
}
