"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/store/useAuthStore";
import { getPostAuthPath } from "@/lib/auth-routing";
import { WorkspaceDashboard } from "@/features/workspaces/components/workspace-dashboard";
import { LandingPage } from "@/features/landing/components/landing-page";

export default function Home() {
  const router = useRouter();
  const { isAuthenticated, user, isLoading } = useAuthStore();

  useEffect(() => {
    if (!isLoading && isAuthenticated && user) {
      const target = getPostAuthPath(user);
      if (target !== "/") {
        router.push(target);
      }
    }
  }, [isAuthenticated, user, isLoading, router]);

  // Prevent landing-page flash while AuthHydration checks/refreshes the cookie session
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] text-[var(--text-3)]">
        <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.5} />
      </div>
    );
  }

  // If user is authenticated and setup is completed, render the full workspace dashboard
  if (isAuthenticated) {
    return <WorkspaceDashboard />;
  }

  // Public Landing Page for unauthenticated visitors
  return <LandingPage />;
}
