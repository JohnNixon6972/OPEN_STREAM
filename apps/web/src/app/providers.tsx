'use client';

import { useEffect } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { usePreferences } from '@/hooks/use-preferences';

/**
 * Applies the stored theme to <html>.
 *
 * The document ships with class="dark" already set (see layout.tsx), so the common case —
 * a user who wants dark, which is the default — never flashes. Only someone who has
 * explicitly chosen light pays for one frame of dark, which is the right trade for an
 * app that is dark-first.
 */
function ThemeSync() {
  const { preferences } = usePreferences();

  useEffect(() => {
    const root = document.documentElement;
    const prefersDark =
      preferences.theme === 'dark' ||
      (preferences.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    root.classList.toggle('dark', prefersDark);

    if (preferences.theme !== 'system') return;

    // Follow the OS while "system" is selected.
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => root.classList.toggle('dark', event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [preferences.theme]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeSync />
      <TooltipProvider>{children}</TooltipProvider>
      <Toaster />
    </>
  );
}
