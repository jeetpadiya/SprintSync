"use client";

interface SprintSyncLogoProps {
  className?: string;
}

/**
 * Renders the SprintSync brand mark from public/sprintsync-logo.jpg.
 */
export function SprintSyncLogo({ className = "h-5 w-5" }: SprintSyncLogoProps) {
  return (
    <img
      src="/sprintsync-logo.jpg"
      alt="SprintSync"
      className={`shrink-0 rounded-[5px] border border-[var(--border)] object-cover ${className}`}
    />
  );
}
