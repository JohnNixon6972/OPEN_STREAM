import { cn } from '@/lib/utils';

/**
 * Wordmark. The glyph is a gamepad silhouette whose right-hand buttons double as the two
 * dots of a signal indicator — the two things this product does, in one mark.
 */
export function Logo({ className, showText = true }: { className?: string; showText?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden focusable="false">
        <rect width="32" height="32" rx="8" className="fill-surface-raised" />
        <path
          d="M9 11h14a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-1.6a2 2 0 0 1-1.6-.8L18 20h-4l-1.8 2.2a2 2 0 0 1-1.6.8H9a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3Z"
          className="fill-primary"
        />
        <path
          d="M11 15v4M9 17h4"
          className="stroke-surface-raised"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="21" cy="16" r="1.3" className="fill-surface-raised" />
        <circle cx="23.4" cy="18.4" r="1.3" className="fill-surface-raised" />
      </svg>
      {showText && (
        <span className="text-[0.95rem] font-semibold tracking-tight">
          Game<span className="text-primary">Room</span>
        </span>
      )}
    </span>
  );
}
