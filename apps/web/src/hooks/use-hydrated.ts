'use client';

import { useSyncExternalStore } from 'react';

/**
 * False during server rendering and the hydration pass, true afterwards.
 *
 * Used to keep credential forms inert until React has attached its submit handler.
 * Without that guard, a fast typist on a slow connection can submit before hydration and
 * the browser performs a NATIVE form submission — which, for a GET form, appends every
 * field to the URL. A password in the address bar ends up in browser history, in server
 * access logs and in Referer headers. (The forms also declare method="post" as a second
 * line of defence.)
 *
 * useSyncExternalStore rather than useEffect+setState: it is the sanctioned way to return
 * a different value on the server than on the client, with no extra render pass.
 */

const subscribe = (): (() => void) => () => {};

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
