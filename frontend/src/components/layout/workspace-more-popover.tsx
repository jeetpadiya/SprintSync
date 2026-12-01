"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Loader2,
  MailPlus,
  Plus,
  UserPlus,
  Users2,
  X,
} from "lucide-react";
import {
  issueKeys,
  useCreateTeam,
  useTeams,
  useWorkspaceMembers,
} from "@/features/issues/hooks/use-issues";
import { onboardingApi } from "@/features/onboarding/api/onboarding-api";
import { useActiveWorkspace, useAuthStore } from "@/store/useAuthStore";
import { WorkspaceRole } from "@/types/issue.types";

interface WorkspaceMorePopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

const POPOVER_WIDTH = 316;

/**
 * Small anchored popup triggered from Workspace -> More in the Sidebar,
 * surfacing quick Team creation and Member invitation alongside summaries.
 */
export function WorkspaceMorePopover({
  open,
  anchorRef,
  onClose,
}: WorkspaceMorePopoverProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthStore();
  const { activeWorkspace } = useActiveWorkspace();
  const isWorkspaceAdmin = activeWorkspace?.role === "ADMIN";

  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 180,
    left: 228,
  });

  // Teams & members queries
  const { data: teams = [], isLoading: teamsLoading } = useTeams(
    activeWorkspace?.id,
    open && isAuthenticated,
  );
  const { data: members = [], isLoading: membersLoading } = useWorkspaceMembers(
    activeWorkspace?.id,
    open && isAuthenticated,
  );

  // Create team form state
  const createTeam = useCreateTeam();
  const [teamName, setTeamName] = useState("");
  const [teamKey, setTeamKey] = useState("");
  const [keyManuallyEdited, setKeyManuallyEdited] = useState(false);

  // Invite member form state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("MEMBER");
  const [isInviting, setIsInviting] = useState(false);

  // Position popup next to the More trigger without clipping viewport edges
  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const estimatedHeight = popoverRef.current?.offsetHeight ?? 420;
      const maxTop = Math.max(12, window.innerHeight - estimatedHeight - 12);
      const top = Math.min(Math.max(12, rect.top - 12), maxTop);
      const left = Math.min(
        rect.right + 8,
        Math.max(12, window.innerWidth - POPOVER_WIDTH - 12),
      );
      setCoords({ top, left });
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, anchorRef, teams.length, members.length]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        anchorRef.current?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isWorkspaceAdmin || !teamName.trim() || teamKey.trim().length < 2) {
      return;
    }

    try {
      const res = await createTeam.mutateAsync({
        name: teamName.trim(),
        key: teamKey.trim().toUpperCase(),
        workspaceId: activeWorkspace?.id,
      });
      setTeamName("");
      setTeamKey("");
      setKeyManuallyEdited(false);
      onClose();
      if (res.team?.key) {
        router.push(`/team/${res.team.key}/issues`);
      }
    } catch {
      // Error toast handled by useCreateTeam
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = inviteEmail.trim();
    if (!isWorkspaceAdmin || !trimmedEmail || isInviting) return;

    setIsInviting(true);
    try {
      await onboardingApi.sendInvites({
        emails: [trimmedEmail],
        workspaceId: activeWorkspace?.id,
        role: inviteRole,
      });
      toast.success("Invitation sent", { description: trimmedEmail });
      setInviteEmail("");
      setInviteRole("MEMBER");
      queryClient.invalidateQueries({
        queryKey: issueKeys.members(activeWorkspace?.id),
      });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to send invitation",
      );
    } finally {
      setIsInviting(false);
    }
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Workspace teams and members"
      style={{ top: coords.top, left: coords.left, width: POPOVER_WIDTH }}
      className="fixed z-50 max-h-[calc(100vh-24px)] overflow-y-auto rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3 text-[var(--text)] shadow-[0_18px_50px_rgba(0,0,0,0.65)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-[var(--text)]">
            {activeWorkspace?.name ?? "Workspace"}
          </p>
          <p className="text-[11px] text-[var(--text-4)]">
            Teams &amp; Members
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close popup"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[var(--radius)] text-[var(--text-4)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      {/* Team Section */}
      <div className="pt-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-3)]">
            <Users2 className="h-3 w-3" strokeWidth={1.75} />
            Teams
            <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-3)]">
              {teams.length}
            </span>
          </span>
          <Link
            href="/settings?tab=teams"
            onClick={onClose}
            className="text-[11px] text-[var(--text-4)] transition-colors hover:text-[var(--text-2)]"
          >
            Manage
          </Link>
        </div>

        {/* Team List */}
        <div className="mt-2 max-h-28 space-y-0.5 overflow-y-auto pr-0.5">
          {teamsLoading ? (
            <div className="flex items-center justify-center py-3 text-[var(--text-4)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
          ) : teams.length === 0 ? (
            <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-2.5 py-2 text-[11.5px] text-[var(--text-4)]">
              No teams yet.
            </p>
          ) : (
            teams.map((team) => (
              <Link
                key={team.id}
                href={`/team/${team.key}/issues`}
                onClick={onClose}
                className="flex h-7 items-center justify-between rounded-[var(--radius)] px-2 text-[12px] text-[var(--text-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text)]"
              >
                <span className="truncate">{team.name}</span>
                <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-4)]">
                  {team.key}
                </span>
              </Link>
            ))
          )}
        </div>

        {/* Create New Team Form */}
        {isWorkspaceAdmin ? (
          <form onSubmit={handleCreateTeam} className="mt-2.5 space-y-1.5">
            <input
              type="text"
              value={teamName}
              onChange={(e) => {
                const value = e.target.value;
                setTeamName(value);
                if (!keyManuallyEdited) {
                  setTeamKey(
                    value
                      .replace(/[^a-zA-Z0-9]/g, "")
                      .slice(0, 3)
                      .toUpperCase(),
                  );
                }
              }}
              placeholder="New team name (e.g. Platform)"
              className="h-7 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={teamKey}
                maxLength={10}
                onChange={(e) => {
                  setKeyManuallyEdited(true);
                  setTeamKey(
                    e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase(),
                  );
                }}
                placeholder="KEY"
                aria-label="Team key"
                className="h-7 w-20 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-[11.5px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  !teamName.trim() ||
                  teamKey.trim().length < 2 ||
                  createTeam.isPending
                }
                className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                {createTeam.isPending ? "Creating..." : "Create team"}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[11px] text-[var(--text-4)]">
            Only workspace admins can create new teams.
          </p>
        )}
      </div>

      <div className="my-3 border-t border-[var(--border)]" />

      {/* Member Section */}
      <div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-3)]">
            <UserPlus className="h-3 w-3" strokeWidth={1.75} />
            Members
            <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-3)]">
              {members.length}
            </span>
          </span>
          <Link
            href="/settings?tab=members"
            onClick={onClose}
            className="text-[11px] text-[var(--text-4)] transition-colors hover:text-[var(--text-2)]"
          >
            Manage
          </Link>
        </div>

        {/* Member List */}
        <div className="mt-2 max-h-32 space-y-1 overflow-y-auto pr-0.5">
          {membersLoading ? (
            <div className="flex items-center justify-center py-3 text-[var(--text-4)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
          ) : members.length === 0 ? (
            <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-2.5 py-2 text-[11.5px] text-[var(--text-4)]">
              No workspace members found.
            </p>
          ) : (
            members.map((member) => {
              const displayName = member.name?.trim() || member.email;
              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius)] px-1.5 py-1 text-[12px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elev)] text-[10px] font-medium text-[var(--text-2)]">
                      {displayName.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[12px] text-[var(--text-2)]">
                        {displayName}
                      </p>
                      <p className="truncate text-[10.5px] text-[var(--text-4)]">
                        {member.email}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.2 text-[10px] text-[var(--text-3)]">
                    {member.role}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Invite Member Form */}
        {isWorkspaceAdmin ? (
          <form onSubmit={handleInviteMember} className="mt-2.5 space-y-1.5">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="h-7 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                aria-label="Select invitation role"
                className="h-7 w-24 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-1.5 text-[11.5px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="MEMBER">Member</option>
                <option value="ADMIN">Admin</option>
                <option value="GUEST">Guest</option>
              </select>
              <button
                type="submit"
                disabled={!inviteEmail.trim() || isInviting}
                className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <MailPlus className="h-3 w-3" strokeWidth={1.75} />
                {isInviting ? "Sending..." : "Invite member"}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[11px] text-[var(--text-4)]">
            Only workspace admins can invite teammates.
          </p>
        )}
      </div>
    </div>
  );
}
