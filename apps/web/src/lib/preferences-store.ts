import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from './preferences';
import type { UserPreferences } from '@/types/api';

/**
 * Preferences as an external store.
 *
 * This is a plain module-level store consumed with `useSyncExternalStore` rather than a
 * React context holding useState. The reason is hydration: preferences live in
 * localStorage, which does not exist on the server, so a useState+useEffect provider must
 * render defaults, then immediately setState — an extra render pass on every page load,
 * and exactly the pattern React 19 flags as a cascading render.
 *
 * useSyncExternalStore handles the split natively: `getServerSnapshot` returns the
 * defaults during SSR and hydration, `getSnapshot` returns the stored values afterwards,
 * and React reconciles them without a mismatch warning.
 *
 * The snapshot MUST be referentially stable between updates — returning a fresh object
 * from getSnapshot would make React re-render forever — hence the module-level cache.
 */

let snapshot: UserPreferences | null = null;
const listeners = new Set<() => void>();

/** Stable object identity for the server/hydration snapshot. */
const SERVER_SNAPSHOT: UserPreferences = DEFAULT_PREFERENCES;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribePreferences(listener: () => void): () => void {
  listeners.add(listener);

  // Keep multiple tabs of the same room in agreement. `storage` only fires in OTHER tabs,
  // so this cannot loop back on the tab that made the change.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && !event.key.startsWith('gameroom.preferences')) return;
    snapshot = loadPreferences();
    emit();
  };

  if (listeners.size === 1 && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

export function getPreferencesSnapshot(): UserPreferences {
  snapshot ??= loadPreferences();
  return snapshot;
}

export function getPreferencesServerSnapshot(): UserPreferences {
  return SERVER_SNAPSHOT;
}

export function updatePreferences(patch: Partial<UserPreferences>): void {
  snapshot = { ...getPreferencesSnapshot(), ...patch };
  savePreferences(snapshot);
  emit();
}

export function resetPreferences(): void {
  snapshot = { ...DEFAULT_PREFERENCES };
  savePreferences(snapshot);
  emit();
}

/** Test seam. */
export function clearPreferencesCache(): void {
  snapshot = null;
}
