"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import {
  useConnectGithub,
  useGithubStatus,
} from "@/features/integrations/hooks/use-github";
import { useActiveWorkspace, useAuthStore } from "@/store/useAuthStore";
import { CheckCircle2, Loader2 } from "lucide-react";

interface GithubStepProps {
  onNext: () => void;
  onSkip: () => void;
}

export function GithubStep({ onNext, onSkip }: GithubStepProps) {
  const { isAuthenticated } = useAuthStore();
  const { activeWorkspaceId } = useActiveWorkspace();
  const { data: status } = useGithubStatus(activeWorkspaceId, isAuthenticated);
  const connectGithub = useConnectGithub();

  const isConnected = Boolean(status?.connection);
  const isConnecting = connectGithub.isPending;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gh = params.get("github");
    if (gh === "connected") {
      toast.success("GitHub App connected");
      onNext();
    } else if (gh === "error" || gh === "forbidden") {
      toast.error("Could not connect GitHub App");
    }
  }, [onNext]);

  const handleConnect = () => {
    if (isConnected) {
      onNext();
      return;
    }

    if (status && !status.configured) {
      toast.info("GitHub App credentials not configured yet", {
        description: "You can skip for now and connect anytime in Settings.",
      });
      return;
    }

    connectGithub.mutate({
      workspaceId: activeWorkspaceId,
      returnTo: "/onboarding",
    });
  };

  return (
    <div>
      {/* Title & Subtitle */}
      <div className="mb-6">
        <h1 className="text-[16px] font-medium text-[var(--text)] tracking-tight">
          Connect GitHub
        </h1>
        <p className="mt-1 text-[13px] text-[var(--text-3)]">
          Automate your pull request and commit workflows
        </p>
      </div>

      {/* Feature Value Propositions */}
      <div className="space-y-3.5 mb-6">
        <div className="border-b border-[var(--border)] pb-3">
          <h2 className="text-[13px] font-medium text-[var(--text)]">
            Code reviews
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
            Review and track linked pull requests directly in SprintSync
          </p>
        </div>

        <div className="border-b border-[var(--border)] pb-3">
          <h2 className="text-[13px] font-medium text-[var(--text)]">
            Automate issues
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
            Auto-link branches and update issue status from PR activity
          </p>
        </div>

        <div>
          <h2 className="text-[13px] font-medium text-[var(--text)]">
            Code context for SprintSync AI
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
            Keep specifications and engineering delivery in sync
          </p>
        </div>
      </div>

      {isConnected && status?.connection && (
        <div className="mb-5 flex items-center gap-2 rounded-[var(--radius)] border border-[var(--success)]/30 bg-[rgba(39,174,96,0.08)] px-3 py-2 text-[12px] text-[var(--success)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Connected to @{status.connection.accountLogin}</span>
        </div>
      )}

      {/* Actions (Skip & Authenticate with GitHub) */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onSkip}
          disabled={isConnecting}
          className="h-8 px-3 text-[13px] font-normal text-[var(--text-4)] transition-colors duration-100 ease-out hover:text-[var(--text-2)] disabled:opacity-50 cursor-pointer"
        >
          Skip
        </button>

        <button
          type="button"
          onClick={handleConnect}
          disabled={isConnecting}
          className="flex h-8 items-center gap-2 rounded-full bg-[var(--bg-elev)] border border-[var(--border)] px-4 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)] transition-colors duration-100 ease-out disabled:opacity-50 cursor-pointer"
        >
          {isConnecting ? (
            <Loader2 className="h-4 w-4 animate-spin text-[var(--text-3)]" strokeWidth={1.5} />
          ) : (
            <svg
              className="h-4 w-4 fill-current text-[var(--text-2)]"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
              />
            </svg>
          )}
          <span>{isConnected ? "Continue" : "Authenticate with GitHub"}</span>
        </button>
      </div>
    </div>
  );
}
