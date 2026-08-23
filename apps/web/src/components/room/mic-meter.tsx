'use client';

import { cn } from '@/lib/utils';

/**
 * Microphone level meter.
 *
 * Fourteen discrete segments rather than a continuous bar: discrete steps read as a level
 * meter at a glance and, more practically, they quantise the animation so a 60 Hz update
 * does not force a layout recalculation on every frame.
 *
 * The last three segments turn amber — that is the "you are clipping / too loud" region,
 * and colour is the fastest way to communicate it without a label.
 */
export function MicMeter({ level, className }: { level: number; className?: string }) {
  const segments = 14;
  const lit = Math.round(Math.min(1, Math.max(0, level)) * segments);

  return (
    <div
      className={cn('flex h-2 items-stretch gap-[3px]', className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
      aria-label="Microphone level"
    >
      {Array.from({ length: segments }, (_, index) => {
        const isLit = index < lit;
        const isHot = index >= segments - 3;
        return (
          <span
            key={index}
            className={cn(
              'flex-1 rounded-[2px] transition-colors duration-75',
              !isLit && 'bg-input',
              isLit && !isHot && 'bg-primary',
              isLit && isHot && 'bg-live',
            )}
          />
        );
      })}
    </div>
  );
}
