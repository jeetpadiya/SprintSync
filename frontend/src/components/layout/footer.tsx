"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LANDING_SECTION_NAV, scrollToLandingSection } from "@/lib/landing-scroll";

export function Footer() {
  const pathname = usePathname();

  const handleSectionClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) => {
    if (pathname === "/" && scrollToLandingSection(sectionId)) {
      e.preventDefault();
    }
  };

  return (
    <footer className="w-full border-t border-[var(--border)] bg-[var(--bg)] py-3 text-[12px] text-[var(--text-4)]">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4">
        <p className="text-[12px]">
          SprintSync. Issue tracking for high-velocity teams.
        </p>
        <div className="flex items-center gap-4">
          {LANDING_SECTION_NAV.map((item) => (
            <Link
              key={item.id}
              href={`/#${item.id}`}
              onClick={(e) => handleSectionClick(e, item.id)}
              className="transition-colors duration-100 ease-out hover:text-[var(--text-2)]"
            >
              {item.label}
            </Link>
          ))}
          <Link href="/login" className="transition-colors duration-100 ease-out hover:text-[var(--text-2)]">
            Log in
          </Link>
        </div>
      </div>
    </footer>
  );
}
