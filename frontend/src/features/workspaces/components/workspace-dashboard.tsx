"use client";

import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { IssueInspector } from "@/features/issues/components/issue-inspector";
import { IssueStatusIcon } from "@/components/ui/issue-status-icon";
import { NotificationFilter } from "@/features/notifications/api/notifications-api";
import {
  useArchiveAllNotifications,
  useDeleteNotification,
  useMarkAllNotificationsRead,
  useNotifications,
  useUpdateNotification,
} from "@/features/notifications/hooks/use-notifications";
import { useModalStore } from "@/store/useModalStore";
import { useActiveWorkspace, useAuthStore } from "@/store/useAuthStore";
import { AppNotification } from "@/types/issue.types";
import {
  Archive,
  ArchiveRestore,
  AtSign,
  Bell,
  Check,
  CheckCheck,
  GitPullRequest,
  Inbox as InboxIcon,
  Loader2,
  MessageSquare,
  Plus,
  Trash2,
  UserCheck,
} from "lucide-react";

function formatShortAge(isoDate: string): string {
  try {
    return formatDistanceToNow(new Date(isoDate), { addSuffix: false })
      .replace("about ", "")
      .replace("less than a minute", "now")
      .replace(" minutes", "m")
      .replace(" minute", "m")
      .replace(" hours", "h")
      .replace(" hour", "h")
      .replace(" days", "d")
      .replace(" day", "d");
  } catch {
    return "";
  }
}

function NotificationTypeBadge({ item }: { item: AppNotification }) {
  switch (item.type) {
    case "ISSUE_MENTIONED":
      return <AtSign className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.75} />;
    case "ISSUE_COMMENT":
      return <MessageSquare className="h-3.5 w-3.5 text-[#38bdf8]" strokeWidth={1.5} />;
    case "ISSUE_ASSIGNED":
      return <UserCheck className="h-3.5 w-3.5 text-[var(--success)]" strokeWidth={1.5} />;
    case "PR_LINKED":
    case "PR_MERGED":
      return (
        <GitPullRequest
          className={`h-3.5 w-3.5 ${
            item.type === "PR_MERGED" ? "text-[var(--accent)]" : "text-[var(--success)]"
          }`}
          strokeWidth={1.5}
        />
      );
    case "ISSUE_STATUS_CHANGED":
      return item.issue ? (
        <IssueStatusIcon status={item.issue.status} className="h-3.5 w-3.5" />
      ) : (
        <Bell className="h-3.5 w-3.5 text-[var(--text-3)]" strokeWidth={1.5} />
      );
    default:
      return <Bell className="h-3.5 w-3.5 text-[var(--text-3)]" strokeWidth={1.5} />;
  }
}

export function WorkspaceDashboard() {
  const { openCreateIssue } = useModalStore();
  const { isAuthenticated } = useAuthStore();
  const { activeWorkspace } = useActiveWorkspace();
  const isGuest = activeWorkspace?.role === "GUEST";

  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [selectedNotificationId, setSelectedNotificationId] = useState<string | null>(
    null
  );
  const [inspectorIssueId, setInspectorIssueId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedNotificationId(null);
    setInspectorIssueId(null);
  }, [activeWorkspace?.id]);

  const { data, isLoading } = useNotifications(
    filter,
    activeWorkspace?.id,
    isAuthenticated
  );
  const updateNotification = useUpdateNotification();
  const markAllRead = useMarkAllNotificationsRead();
  const archiveAll = useArchiveAllNotifications();
  const deleteNotification = useDeleteNotification();

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const selectedNotification =
    notifications.find((n) => n.id === selectedNotificationId) ?? null;

  const activeIssueId =
    inspectorIssueId ?? selectedNotification?.issueId ?? null;

  const handleSelectNotification = (notif: AppNotification) => {
    setSelectedNotificationId(notif.id);
    setInspectorIssueId(notif.issueId ?? null);

    if (!notif.isRead) {
      updateNotification.mutate({ id: notif.id, data: { isRead: true } });
    }
  };

  return (
    <WorkspaceShell>
      {/* Top Header Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-medium text-[var(--text)] tracking-tight">
              Inbox
            </span>
            {unreadCount > 0 && (
              <span className="rounded bg-[var(--accent)]/20 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                {unreadCount} unread
              </span>
            )}
          </div>

          <div className="flex items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "unread", label: "Unread" },
                { id: "archived", label: "Archived" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setSelectedNotificationId(null);
                  setInspectorIssueId(null);
                }}
                className={`h-5 rounded-[3px] px-2 text-[11px] transition-colors cursor-pointer ${
                  filter === tab.id
                    ? "bg-[rgba(255,255,255,0.08)] font-medium text-[var(--text)]"
                    : "text-[var(--text-4)] hover:text-[var(--text-2)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[var(--text-4)]">
          {!isGuest && (
            <button
              type="button"
              onClick={() => openCreateIssue()}
              className="flex h-6 items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-2 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] transition-colors duration-100 ease-out cursor-pointer"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
              <span>New</span>
            </button>
          )}
          <button
            type="button"
            title="Mark all as read"
            disabled={unreadCount === 0 || markAllRead.isPending}
            onClick={() => markAllRead.mutate(activeWorkspace?.id)}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-2)] disabled:opacity-40 transition-colors duration-100 ease-out cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            title="Archive all"
            disabled={
              filter === "archived" ||
              notifications.length === 0 ||
              archiveAll.isPending
            }
            onClick={() => {
              archiveAll.mutate(activeWorkspace?.id, {
                onSuccess: () => {
                  setSelectedNotificationId(null);
                  setInspectorIssueId(null);
                },
              });
            }}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-2)] disabled:opacity-40 transition-colors duration-100 ease-out cursor-pointer"
          >
            <Archive className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </header>

      {/* Master-Detail Split Pane */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Column: Notification Feed */}
        <div className="w-[340px] shrink-0 border-r border-[var(--border)] overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-[var(--text-4)]">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <InboxIcon
                className="mb-2.5 h-8 w-8 text-[var(--text-4)] opacity-60"
                strokeWidth={1.25}
              />
              <p className="text-[13px] font-medium text-[var(--text-2)]">
                {filter === "unread"
                  ? "All caught up"
                  : filter === "archived"
                    ? "No archived notifications"
                    : "Your Inbox is empty"}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-4)]">
                {filter === "unread"
                  ? "You have no unread notifications right now."
                  : "Assignments, @mentions, status updates, comments, and PR activity appear here."}
              </p>
            </div>
          ) : (
            notifications.map((notif) => {
              const isSelected = notif.id === selectedNotificationId;
              return (
                <div
                  key={notif.id}
                  onClick={() => handleSelectNotification(notif)}
                  className={`group flex items-start gap-2.5 p-3 border-b border-[var(--border)] transition-colors duration-100 ease-out cursor-pointer ${
                    isSelected
                      ? "bg-[rgba(255,255,255,0.06)]"
                      : "hover:bg-[rgba(255,255,255,0.02)]"
                  }`}
                >
                  <div className="mt-1 flex items-center gap-1.5 shrink-0">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        notif.isRead ? "bg-transparent" : "bg-[var(--accent)]"
                      }`}
                    />
                    <div className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-elev)]">
                      <NotificationTypeBadge item={notif} />
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] font-medium text-[var(--text-4)]">
                        {notif.actor?.name || "GitHub"}
                        {notif.issue?.identifier ? ` · ${notif.issue.identifier}` : ""}
                      </span>
                      <span className="shrink-0 text-[10px] text-[var(--text-4)]">
                        {formatShortAge(notif.createdAt)}
                      </span>
                    </div>

                    <h4
                      className={`mt-0.5 truncate text-[13px] tracking-tight ${
                        notif.isRead
                          ? "font-normal text-[var(--text-2)]"
                          : "font-medium text-[var(--text)]"
                      }`}
                    >
                      {notif.title}
                    </h4>

                    {notif.body && (
                      <p className="mt-0.5 truncate text-[12px] text-[var(--text-3)]">
                        {notif.body}
                      </p>
                    )}

                    {/* Hover quick actions */}
                    <div className="mt-1.5 hidden items-center gap-1 group-hover:flex">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateNotification.mutate({
                            id: notif.id,
                            data: { isRead: !notif.isRead },
                          });
                        }}
                        className="flex h-5 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 text-[10px] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
                      >
                        <Check className="h-2.5 w-2.5" />
                        <span>{notif.isRead ? "Unread" : "Mark read"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateNotification.mutate(
                            {
                              id: notif.id,
                              data: { isArchived: !notif.isArchived },
                            },
                            {
                              onSuccess: () => {
                                if (selectedNotificationId === notif.id) {
                                  setSelectedNotificationId(null);
                                  setInspectorIssueId(null);
                                }
                              },
                            }
                          );
                        }}
                        className="flex h-5 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-elev)] px-1.5 text-[10px] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {notif.isArchived ? (
                          <>
                            <ArchiveRestore className="h-2.5 w-2.5" />
                            <span>Unarchive</span>
                          </>
                        ) : (
                          <>
                            <Archive className="h-2.5 w-2.5" />
                            <span>Archive</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        title="Delete notification"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNotification.mutate(notif.id, {
                            onSuccess: () => {
                              if (selectedNotificationId === notif.id) {
                                setSelectedNotificationId(null);
                                setInspectorIssueId(null);
                              }
                            },
                          });
                        }}
                        className="flex h-5 w-5 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-4)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Detail Pane */}
        <div className="flex flex-1 flex-col overflow-y-auto bg-[var(--bg)] p-8">
          {activeIssueId ? (
            <IssueInspector
              issueId={activeIssueId}
              onSelectIssue={(id) => setInspectorIssueId(id)}
              onDeleted={() => {
                setSelectedNotificationId(null);
                setInspectorIssueId(null);
              }}
              className="max-w-2xl space-y-5"
            />
          ) : (
            <div className="flex flex-1 items-center justify-center select-none">
              <div className="flex flex-col items-center justify-center text-center">
                <div className="mb-3 text-[var(--text-4)] opacity-60">
                  <InboxIcon className="h-12 w-12" strokeWidth={1.15} />
                </div>
                <p className="text-[12px] text-[var(--text-4)] font-normal">
                  Select a notification to view the linked issue
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </WorkspaceShell>
  );
}
