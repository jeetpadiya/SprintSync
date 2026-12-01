"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { authApi } from "@/features/auth/api/auth-api";
import { useAgentStatus } from "@/features/agent/hooks/use-agent";
import {
  useConnectGithub,
  useGithubStatus,
} from "@/features/integrations/hooks/use-github";
import { ApiError } from "@/lib/api-client";
import { ENDPOINTS } from "@/lib/endpoints";
import { useActiveWorkspace, useAuthStore } from "@/store/useAuthStore";
import {
  ArrowUpRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Sparkles,
  Unlink,
} from "lucide-react";

interface ConnectedAccountsSectionProps {
  onOpenWorkspaceGithub: () => void;
}

export function ConnectedAccountsSection({
  onOpenWorkspaceGithub,
}: ConnectedAccountsSectionProps) {
  const { user, setUser, isAuthenticated } = useAuthStore();
  const { activeWorkspace } = useActiveWorkspace();
  const isWorkspaceAdmin = activeWorkspace?.role === "ADMIN";

  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [isDisconnectingGoogle, setIsDisconnectingGoogle] = useState(false);

  const { data: githubStatus, isLoading: githubLoading } = useGithubStatus(
    activeWorkspace?.id,
    isAuthenticated
  );
  const connectGithub = useConnectGithub();
  const { data: agentStatus, isLoading: agentLoading } =
    useAgentStatus(isAuthenticated);

  // Handle Google link callback query params (?oauthSuccess / ?oauthError)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthSuccess = params.get("oauthSuccess");
    const oauthError = params.get("oauthError");

    if (!oauthSuccess && !oauthError) return;

    if (oauthSuccess === "google_linked") {
      toast.success("Google account connected");
      authApi
        .getMe()
        .then((res) => {
          if (res.user) setUser(res.user);
        })
        .catch(() => {});
    } else if (oauthError) {
      toast.error(oauthError);
    }

    params.delete("oauthSuccess");
    params.delete("oauthError");
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (qs ? `?${qs}` : "")
    );
  }, [setUser]);

  const handleConnectGoogle = () => {
    setIsConnectingGoogle(true);
    const returnTo = "/settings?tab=connected-accounts";
    window.location.href = `${
      ENDPOINTS.AUTH.GOOGLE
    }?mode=link&returnTo=${encodeURIComponent(returnTo)}`;
  };

  const handleDisconnectGoogle = async () => {
    setIsDisconnectingGoogle(true);
    try {
      const res = await authApi.disconnectGoogle();
      if (res.user) {
        setUser(res.user);
      }
      toast.success("Google account disconnected");
    } catch (error) {
      if (error instanceof ApiError) {
        toast.error(error.message);
      } else {
        toast.error("Failed to disconnect Google account");
      }
    } finally {
      setIsDisconnectingGoogle(false);
    }
  };

  const isGoogleConnected = Boolean(user?.googleConnected);
  const hasPassword = Boolean(user?.hasPassword);
  const githubConnected = Boolean(githubStatus?.connection);
  const githubReposCount = githubStatus?.repositories?.length ?? 0;

  return (
    <>
      <div>
        <h1 className="text-[18px] font-medium tracking-tight text-[var(--text)]">
          Connected accounts
        </h1>
        <p className="mt-1 text-[12px] text-[var(--text-3)]">
          Manage your personal sign-in methods and connected workspace apps.
        </p>
      </div>

      {/* Personal Sign-in Connections */}
      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] divide-y divide-[var(--border)]">
        <div className="px-5 py-3 text-[11px] font-medium uppercase tracking-wider text-[var(--text-4)]">
          Sign-in &amp; Identity
        </div>

        {/* Google Account */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)]">
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  Google
                </span>
                {isGoogleConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Connected
                  </span>
                ) : (
                  <span className="rounded-full border border-[var(--border)] bg-[var(--bg-elev)] px-2 py-0.5 text-[10.5px] text-[var(--text-4)]">
                    Not connected
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
                {isGoogleConnected
                  ? `Linked to ${user?.email} for one-click sign-in.`
                  : "Link your Google account for faster one-click login."}
              </p>
              {isGoogleConnected && !hasPassword && (
                <p className="mt-1 text-[11px] text-[var(--text-4)]">
                  Set a password below before disconnecting Google.
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {isGoogleConnected ? (
              <button
                type="button"
                disabled={!hasPassword || isDisconnectingGoogle}
                onClick={handleDisconnectGoogle}
                title={
                  !hasPassword
                    ? "Set a password first to unlink Google"
                    : "Disconnect Google Sign-In"
                }
                className="flex h-8 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-elev)] px-3 text-[12px] font-medium text-[var(--text-2)] hover:border-[var(--danger)]/50 hover:text-[var(--danger)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {isDisconnectingGoogle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Unlink className="h-3.5 w-3.5" strokeWidth={1.6} />
                )}
                <span>Disconnect</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isConnectingGoogle}
                onClick={handleConnectGoogle}
                className="flex h-8 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isConnectingGoogle && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Connect Google</span>
              </button>
            )}
          </div>
        </div>

        {/* Email & Password / OTP */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-2)]">
              <KeyRound className="h-4 w-4" strokeWidth={1.6} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  Email &amp; Password / OTP
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                    hasPassword
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {hasPassword ? "Password + OTP active" : "OTP only (no password)"}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
                {hasPassword
                  ? `Sign in anytime with your password or 6-digit OTP sent to ${user?.email}.`
                  : `You currently sign in with Google or Email OTP. Set a password if you also want password login.`}
              </p>
            </div>
          </div>

          <Link
            href={`/forgot-password?email=${encodeURIComponent(
              user?.email || ""
            )}`}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-elev)] px-3 text-[12px] font-medium text-[var(--text-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] transition-colors"
          >
            <span>{hasPassword ? "Reset password" : "Set password"}</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-4)]" />
          </Link>
        </div>
      </section>

      {/* Connected Workspace Apps */}
      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] divide-y divide-[var(--border)]">
        <div className="px-5 py-3 text-[11px] font-medium uppercase tracking-wider text-[var(--text-4)]">
          Workspace Apps ({activeWorkspace?.name || "Active workspace"})
        </div>

        {/* GitHub App */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text)]">
              <svg
                className="h-4 w-4 fill-current"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  GitHub App
                </span>
                {githubLoading ? (
                  <span className="text-[11px] text-[var(--text-4)]">
                    Checking...
                  </span>
                ) : githubConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Connected
                  </span>
                ) : (
                  <span className="rounded-full border border-[var(--border)] bg-[var(--bg-elev)] px-2 py-0.5 text-[10.5px] text-[var(--text-4)]">
                    Not connected
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
                {githubConnected
                  ? `Installed on @${githubStatus?.connection?.accountLogin} · ${githubReposCount} linked repositor${githubReposCount === 1 ? "y" : "ies"}.`
                  : "Link GitHub repositories to auto-sync Pull Requests with SprintSync issues."}
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {githubConnected ? (
              <button
                type="button"
                onClick={onOpenWorkspaceGithub}
                className="flex h-8 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-elev)] px-3 text-[12px] font-medium text-[var(--text-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] transition-colors cursor-pointer"
              >
                <span>Manage</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-4)]" />
              </button>
            ) : isWorkspaceAdmin ? (
              <button
                type="button"
                disabled={connectGithub.isPending}
                onClick={() =>
                  connectGithub.mutate({
                    workspaceId: activeWorkspace?.id,
                    returnTo: "/settings?tab=connected-accounts",
                  })
                }
                className="flex h-8 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {connectGithub.isPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Connect GitHub</span>
              </button>
            ) : (
              <span className="text-[11.5px] text-[var(--text-4)]">
                Admin required to install
              </span>
            )}
          </div>
        </div>

        {/* Gemini Hybrid RAG Agent */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--accent)]">
              <Sparkles className="h-4 w-4" strokeWidth={1.6} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text)]">
                  Google Gemini AI (Agent RAG)
                </span>
                {agentLoading ? (
                  <span className="text-[11px] text-[var(--text-4)]">
                    Checking...
                  </span>
                ) : agentStatus?.configured ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Active
                  </span>
                ) : (
                  <span className="rounded-full border border-[var(--border)] bg-[var(--bg-elev)] px-2 py-0.5 text-[10.5px] text-[var(--text-4)]">
                    Not configured
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-3)]">
                {agentStatus?.configured
                  ? `${agentStatus.indexedCount} workspace item${agentStatus.indexedCount === 1 ? "" : "s"} indexed in pgvector for semantic search & tool actions.`
                  : "Requires GEMINI_API_KEY in Backend/.env."}
              </p>
            </div>
          </div>

          <Link
            href="/agent"
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--bg-elev)] px-3 text-[12px] font-medium text-[var(--text-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] transition-colors"
          >
            <span>Open Agent</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-4)]" />
          </Link>
        </div>
      </section>
    </>
  );
}
