"use client";

import { useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  useConnectGithub,
  useDisconnectGithub,
  useGithubStatus,
  useSyncGithub,
  useUpdateGithubRepo,
} from "@/features/integrations/hooks/use-github";
import { useTeams } from "@/features/issues/hooks/use-issues";
import {
  CheckCircle2,
  ExternalLink,
  GitPullRequest,
  Loader2,
  Lock,
  RefreshCw,
  Unplug,
} from "lucide-react";

interface GithubSettingsSectionProps {
  workspaceId?: string;
  isWorkspaceAdmin: boolean;
  isGuest: boolean;
  enabled: boolean;
}

export function GithubSettingsSection({
  workspaceId,
  isWorkspaceAdmin,
  isGuest,
  enabled,
}: GithubSettingsSectionProps) {
  const { data, isLoading } = useGithubStatus(workspaceId, enabled);
  const { data: teams = [] } = useTeams(workspaceId, enabled);
  const connectGithub = useConnectGithub();
  const syncGithub = useSyncGithub();
  const updateRepo = useUpdateGithubRepo();
  const disconnectGithub = useDisconnectGithub();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gh = params.get("github");
    if (gh === "connected") {
      toast.success("GitHub App connected and repositories synced");
    } else if (gh === "forbidden") {
      toast.error("GitHub connection denied (Admin access required)");
    } else if (gh === "error") {
      toast.error("GitHub connection failed. Check app credentials and try again.");
    } else if (gh === "cancelled") {
      toast.info("GitHub App installation cancelled");
    }
  }, []);

  const connection = data?.connection ?? null;
  const repositories = data?.repositories ?? [];
  const pullRequests = data?.pullRequests ?? [];
  const configured = data?.configured ?? false;

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[18px] font-medium tracking-tight text-[var(--text)]">
            GitHub Integration
          </h1>
          <p className="mt-1 text-[12px] text-[var(--text-3)]">
            Connect your GitHub App installation to link pull requests and automate issue statuses.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12 text-[var(--text-4)]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : !connection ? (
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--text)]">
                <GitPullRequest className="h-4 w-4 text-[var(--text-3)]" />
                <span>Connect GitHub App</span>
              </div>
              <p className="text-[12px] text-[var(--text-3)] max-w-lg">
                Mention an issue key like <span className="font-mono text-[var(--text-2)]">ENG-12</span> in a branch name, PR title, or PR body to automatically link PRs and transition issues to In Review or Done.
              </p>
            </div>

            {isWorkspaceAdmin && (
              <button
                type="button"
                disabled={connectGithub.isPending}
                onClick={() =>
                  connectGithub.mutate({
                    workspaceId,
                    returnTo: "/settings?tab=integrations",
                  })
                }
                className="flex h-8 shrink-0 items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {connectGithub.isPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Install GitHub App</span>
              </button>
            )}
          </div>

          {!configured && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-[12px] text-[var(--text-3)] space-y-1">
              <div className="font-medium text-[var(--text-2)]">
                Backend configuration pending
              </div>
              <p>
                Add <span className="font-mono">GITHUB_APP_ID</span>,{" "}
                <span className="font-mono">GITHUB_APP_SLUG</span>,{" "}
                <span className="font-mono">GITHUB_CLIENT_ID</span>,{" "}
                <span className="font-mono">GITHUB_CLIENT_SECRET</span>,{" "}
                <span className="font-mono">GITHUB_PRIVATE_KEY</span>, and{" "}
                <span className="font-mono">GITHUB_WEBHOOK_SECRET</span> to{" "}
                <span className="font-mono">Backend/.env</span> and restart the backend server.
              </p>
            </div>
          )}

          {!isWorkspaceAdmin && (
            <p className="text-[12px] text-[var(--text-4)]">
              Only workspace admins can install or connect GitHub for this workspace.
            </p>
          )}
        </section>
      ) : (
        <>
          {/* Connection Status Card */}
          <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[rgba(39,174,96,0.12)] text-[var(--success)]">
                  <CheckCircle2 className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--text)]">
                    <span>@{connection.accountLogin}</span>
                    <span className="rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                      {connection.accountType}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-4)]">
                    Installation #{connection.installationId} ·{" "}
                    {repositories.length} repositor
                    {repositories.length === 1 ? "y" : "ies"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!isGuest && (
                  <button
                    type="button"
                    disabled={syncGithub.isPending}
                    onClick={() => syncGithub.mutate(workspaceId)}
                    className="flex h-7 items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-elev)] px-2.5 text-[12px] text-[var(--text-2)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${syncGithub.isPending ? "animate-spin" : ""}`}
                    />
                    <span>Sync PRs</span>
                  </button>
                )}

                {isWorkspaceAdmin && (
                  <>
                    <button
                      type="button"
                      disabled={connectGithub.isPending}
                      onClick={() =>
                        connectGithub.mutate({
                          workspaceId,
                          returnTo: "/settings?tab=integrations",
                        })
                      }
                      className="flex h-7 items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-2.5 text-[12px] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <span>Configure repos</span>
                    </button>

                    <button
                      type="button"
                      disabled={disconnectGithub.isPending}
                      onClick={() => disconnectGithub.mutate(workspaceId)}
                      title="Disconnect GitHub"
                      className="flex h-7 items-center gap-1 rounded-[var(--radius)] border border-[var(--danger)]/40 bg-[rgba(235,87,87,0.08)] px-2.5 text-[12px] text-[var(--danger)] hover:bg-[rgba(235,87,87,0.16)] disabled:opacity-50 cursor-pointer"
                    >
                      <Unplug className="h-3 w-3" />
                      <span>Disconnect</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Repositories List */}
          <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-medium text-[var(--text)]">
                Connected Repositories ({repositories.length})
              </h2>
              <span className="text-[11px] text-[var(--text-4)]">
                Auto-links PRs containing issue keys
              </span>
            </div>

            {repositories.length === 0 ? (
              <p className="text-[12px] text-[var(--text-4)] py-2">
                No repositories granted to this GitHub App installation yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                {repositories.map((repo) => (
                  <div
                    key={repo.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-[12px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate font-mono text-[var(--text)]">
                        {repo.fullName}
                      </span>
                      {repo.isPrivate && (
                        <Lock className="h-3 w-3 shrink-0 text-[var(--text-4)]" />
                      )}
                      <span className="rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] text-[var(--text-4)]">
                        {repo.defaultBranch}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isWorkspaceAdmin && (
                        <select
                          value={repo.teamId ?? ""}
                          onChange={(e) =>
                            updateRepo.mutate({
                              repoId: repo.id,
                              data: { teamId: e.target.value || null },
                            })
                          }
                          aria-label={`Team mapping for ${repo.fullName}`}
                          className="h-6 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[11px] text-[var(--text-3)]"
                        >
                          <option value="">All teams</option>
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.key} · {t.name}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        disabled={!isWorkspaceAdmin || updateRepo.isPending}
                        onClick={() =>
                          updateRepo.mutate({
                            repoId: repo.id,
                            data: { syncEnabled: !repo.syncEnabled },
                          })
                        }
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          repo.syncEnabled
                            ? "bg-[rgba(39,174,96,0.14)] text-[var(--success)]"
                            : "bg-[var(--bg-elev)] text-[var(--text-4)]"
                        } ${isWorkspaceAdmin ? "cursor-pointer" : "opacity-75"}`}
                      >
                        {repo.syncEnabled ? "Sync on" : "Paused"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recently Linked Pull Requests */}
          <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg-panel)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-medium text-[var(--text)]">
                Linked Pull Requests ({pullRequests.length})
              </h2>
              <Link
                href="/reviews"
                className="text-[11px] text-[var(--accent)] hover:underline"
              >
                Open Reviews Queue
              </Link>
            </div>

            {pullRequests.length === 0 ? (
              <p className="text-[12px] text-[var(--text-4)] py-2">
                No PRs linked yet. Include an issue key (e.g.{" "}
                <span className="font-mono">ENG-1</span>) in a PR title or branch name and click Sync PRs.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                {pullRequests.slice(0, 8).map((pr) => (
                  <a
                    key={pr.id}
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 py-2 text-[12px] hover:bg-[var(--bg-hover)] px-1 rounded transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-[var(--text-4)] shrink-0">
                        {pr.issueIdentifier}
                      </span>
                      <span className="truncate text-[var(--text-2)]">
                        #{pr.prNumber} {pr.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                        {pr.state}
                      </span>
                      <ExternalLink className="h-3 w-3 text-[var(--text-4)]" />
                    </div>
                  </a>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
