'use client';

import { useEffect, useRef } from 'react';

/**
 * Global keyboard shortcuts.
 *
 * Two rules that matter more than the key mapping itself:
 *
 *  1. NEVER fire while the user is typing. A room has a rename field, an invite box and
 *     other inputs; a bare "M" that mutes you mid-word would be infuriating. Editable
 *     targets are excluded before anything else is considered.
 *
 *  2. Bare letters are ignored when any modifier is held, so "M" does not fight with
 *     Cmd+M (minimise). The explicit Ctrl/Cmd+Shift combinations are matched separately.
 *
 * Handlers live in a ref so the listener attaches exactly once and callers need not
 * memoise anything.
 */

export interface ShortcutHandlers {
  onToggleMic?: () => void;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onStopScreenShare?: () => void;
  onToggleDebug?: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable ||
    // Radix menus and dialogs focus an element where letter keys drive typeahead.
    target.closest('[role="menu"],[role="listbox"],[role="dialog"]') !== null
  );
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers, enabled = true): void {
  const handlersRef = useRef(handlers);
  // Written in an effect rather than during render: a render-phase ref mutation is not
  // safe under concurrent rendering, where a render can be thrown away and replayed.
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat) return;
      if (isEditableTarget(event.target)) return;

      const current = handlersRef.current;
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && event.shiftKey) {
        const key = event.key.toLowerCase();
        if (key === 'd') {
          event.preventDefault();
          current.onToggleDebug?.();
          return;
        }
        if (key === 'm') {
          event.preventDefault();
          current.onToggleMic?.();
        }
        return;
      }

      if (modifier || event.altKey) return;

      switch (event.key.toLowerCase()) {
        case 'm':
          event.preventDefault();
          current.onToggleMic?.();
          break;
        case 'v':
          event.preventDefault();
          current.onToggleCamera?.();
          break;
        case 's':
          event.preventDefault();
          current.onToggleScreenShare?.();
          break;
        case 'escape':
          current.onStopScreenShare?.();
          break;
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
