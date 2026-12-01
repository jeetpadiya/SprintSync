"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { useAuthStore } from "@/store/useAuthStore";
import { SprintSyncLogo } from "@/components/ui/sprintsync-logo";
import { LANDING_SECTION_NAV, scrollToLandingSection } from "@/lib/landing-scroll";

export function Navbar() {
  const pathname = usePathname();
  const { user, isAuthenticated } = useAuthStore();
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/" || isAuthenticated) {
      setActiveSection(null);
      return;
    }

    const handleScroll = () => {
      const marker = window.scrollY + 140;
      let current: string | null = null;

      for (const item of LANDING_SECTION_NAV) {
        const el = document.getElementById(item.id);
        if (el && el.offsetTop <= marker) {
          current = item.id;
        }
      }

      setActiveSection(current);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname, isAuthenticated]);

  const handleSectionClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) => {
    setMobileMenuOpen(false);
    if (pathname === "/" && scrollToLandingSection(sectionId)) {
      e.preventDefault();
      setActiveSection(sectionId);
    }
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[var(--border)] bg-[var(--bg)]">
      <div className="mx-auto flex h-11 max-w-6xl items-center justify-between px-4">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2 text-[var(--text)] transition-colors duration-100 ease-out hover:text-white">
          <SprintSyncLogo className="h-5 w-5" />
          <span className="text-[13px] font-medium tracking-tight">
            SprintSync
          </span>
        </Link>

        {/* Actions */}
        <nav className="flex items-center gap-2">
          {isAuthenticated && user ? (
            <div className="flex items-center gap-2.5">
              <span className="text-[13px] text-[var(--text-3)]">
                {user.email}
              </span>
              <div className="flex h-6 w-6 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] text-[12px] font-medium text-[var(--text-2)]">
                {user.name.charAt(0).toUpperCase()}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-3">
              <div className="hidden items-center gap-4 text-[13px] text-[var(--text-3)] sm:flex">
                {LANDING_SECTION_NAV.map((item) => {
                  const isActive = activeSection === item.id;
                  return (
                    <Link
                      key={item.id}
                      href={`/#${item.id}`}
                      onClick={(e) => handleSectionClick(e, item.id)}
                      className={`transition-colors duration-100 ease-out hover:text-[var(--text)] ${
                        isActive ? "font-medium text-[var(--text)]" : ""
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5">
                <Link
                  href="/login"
                  className="flex h-7 items-center px-2.5 text-[13px] font-normal text-[var(--text-3)] transition-colors duration-100 ease-out hover:text-[var(--text)]"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="flex h-7 items-center rounded-[var(--radius)] bg-[var(--accent)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors duration-100 ease-out hover:bg-[var(--accent-hover)]"
                >
                  Sign up
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileMenuOpen}
                  className="flex h-7 w-7 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:hidden"
                >
                  {mobileMenuOpen ? (
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Menu className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>
          )}
        </nav>
      </div>

      {/* Mobile Navigation Drawer */}
      {!isAuthenticated && mobileMenuOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--bg-panel)] px-4 py-2.5 sm:hidden">
          <div className="flex flex-col gap-1">
            {LANDING_SECTION_NAV.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <Link
                  key={item.id}
                  href={`/#${item.id}`}
                  onClick={(e) => handleSectionClick(e, item.id)}
                  className={`flex h-8 items-center justify-between rounded-[var(--radius)] px-2.5 text-[13px] transition-colors ${
                    isActive
                      ? "bg-[var(--bg-hover)] font-medium text-[var(--text)]"
                      : "text-[var(--text-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
}
