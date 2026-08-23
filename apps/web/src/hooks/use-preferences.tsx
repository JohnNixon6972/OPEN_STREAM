'use client';

import { useMemo, useSyncExternalStore } from 'react';
import {
  getPreferencesServerSnapshot,
  getPreferencesSnapshot,
  resetPreferences,
  subscribePreferences,
  updatePreferences,
} from '@/lib/preferences-store';
import type { UserPreferences } from '@/types/api';

/**
 * Access to local user preferences.
 *
 * No provider needed — the store is a module singleton (see lib/preferences-store.ts),
 * which is the right shape for something that is genuinely global to the tab and has no
 * server counterpart.
 */

export interface UsePreferencesResult {
  preferences: UserPreferences;
  /** Shallow-merge an update and persist it. */
  update: (patch: Partial<UserPreferences>) => void;
  reset: () => void;
}

export function usePreferences(): UsePreferencesResult {
  const preferences = useSyncExternalStore(
    subscribePreferences,
    getPreferencesSnapshot,
    getPreferencesServerSnapshot,
  );

  return useMemo(
    () => ({ preferences, update: updatePreferences, reset: resetPreferences }),
    [preferences],
  );
}
