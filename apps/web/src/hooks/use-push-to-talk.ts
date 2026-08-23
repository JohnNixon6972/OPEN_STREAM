'use client';

import { useEffect, useRef } from 'react';

/**
 * Push-to-talk.
 *
 * Subtleties this handles that a naive keydown/keyup pair does not:
 *
 *  * KEY REPEAT. Holding a key fires keydown continuously; without the guard we would
 *    call unmute dozens of times a second.
 *  * LOST KEYUP. If the user alt-tabs into their game while holding the key, the keyup
 *    lands in the other window and the browser never sees it — leaving the microphone
 *    open. The blur/visibilitychange handlers force a release, which is the difference
 *    between "push to talk" and "accidentally broadcast your whole evening".
 *  * TYPING. Space is the default key and is also how you scroll a page and activate a
 *    focused button, so editable targets are excluded and the default is prevented.
 */

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export interface PushToTalkOptions {
  enabled: boolean;
  /** KeyboardEvent.code, e.g. "Space", "KeyT". */
  key: string;
  onPress: () => void;
  onRelease: () => void;
}

export function usePushToTalk(options: PushToTalkOptions): void {
  const { enabled, key } = options;
  const callbacksRef = useRef(options);
  // Written in an effect rather than during render: a render-phase ref mutation is not
  // safe under concurrent rendering, where a render can be thrown away and replayed.
  useEffect(() => {
    callbacksRef.current = options;
  });
  const heldRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    const release = () => {
      if (!heldRef.current) return;
      heldRef.current = false;
      callbacksRef.current.onRelease();
    };

    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== key || event.repeat) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      if (heldRef.current) return;
      heldRef.current = true;
      callbacksRef.current.onPress();
    }

    function onKeyUp(event: KeyboardEvent) {
      if (event.code !== key) return;
      event.preventDefault();
      release();
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    // Safety nets for a keyup we will never receive.
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
      release();
    };
  }, [enabled, key]);
}
