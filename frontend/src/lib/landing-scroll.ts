export const LANDING_SECTION_NAV = [
  { id: "ai-agent", label: "AI Agent" },
  { id: "github", label: "GitHub Sync" },
  { id: "features", label: "Features" },
] as const;

const NAVBAR_OFFSET_PX = 52;

/**
 * Smoothly auto-scrolls to a landing page section below the sticky navbar.
 * Returns true when the target element exists on the current page.
 */
export function scrollToLandingSection(sectionId: string): boolean {
  if (typeof window === "undefined") return false;

  const target = document.getElementById(sectionId);
  if (!target) return false;

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const targetTop = target.getBoundingClientRect().top + window.scrollY - NAVBAR_OFFSET_PX;

  window.scrollTo({
    top: Math.max(0, targetTop),
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });

  if (window.location.hash !== `#${sectionId}`) {
    window.history.replaceState(null, "", `#${sectionId}`);
  }

  return true;
}
