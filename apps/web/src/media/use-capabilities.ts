'use client';

import { useSyncExternalStore } from 'react';
import { detectCapabilities, SSR_CAPABILITIES, type BrowserCapabilities } from './capabilities';

/**
 * Browser capabilities as a React value.
 *
 * `useSyncExternalStore` rather than useEffect+setState. Capability detection reads
 * `navigator`, which does not exist during server rendering, so the naive approach is to
 * render a placeholder and correct it in an effect — that is an extra render pass on
 * every mount and React 19 rightly flags it.
 *
 * useSyncExternalStore is built for exactly this shape: `getServerSnapshot` returns the
 * conservative SSR answer, `getSnapshot` returns the real one, and React reconciles the
 * two during hydration without a mismatch warning or a wasted render.
 *
 * The result is memoised at module scope because it can never change for the life of the
 * page — and because getSnapshot MUST return a referentially stable value or React will
 * loop forever.
 */

let cached: BrowserCapabilities | null = null;

/** Capabilities never change at runtime, so there is nothing to subscribe to. */
function subscribe(): () => void {
  return () => {};
}

function getSnapshot(): BrowserCapabilities {
  cached ??= detectCapabilities();
  return cached;
}

function getServerSnapshot(): BrowserCapabilities {
  return SSR_CAPABILITIES;
}

export function useCapabilities(): BrowserCapabilities {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
