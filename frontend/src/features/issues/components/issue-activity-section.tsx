"use client";

import { useMemo, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  useCreateComment,
  useDeleteComment,
  useIssueTimeline,
  useUpdateComment,
} from "@/features/issues/hooks/use-issues";
import { STATUS_LABELS } from "@/components/ui/issue-status-icon";
import { PRIORITY_LABELS } from "@/components/ui/issue-priority-icon";
import {
  IssueActivity,
  IssueComment,
  IssuePriority,
  IssueStatus,
  WorkspaceMember,
} from "@/types/issue.types";
import {
  Activity,
  Check,
  Loader2,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  X,
} from "lucide-react";

type TimelineFilter = "all" | "comments" | "activity";

interface IssueActivitySectionProps {
  issueId: string;
  currentUserId?: string;
  members: WorkspaceMember[];
  enabled: boolean;
}

type TimelineItem =
  | { kind: "comment"; createdAt: string; item: IssueComment }
  | { kind: "activity"; createdAt: string; item: IssueActivity };

function formatRelativeTime(isoDate: string): string {
  try {
    return formatDistanceToNow(new Date(isoDate), { addSuffix: true });
  } catch {
    return "";
  }
}

function describeActivity(
  activity: IssueActivity,
  membersById: Map<string, WorkspaceMember>
): string {
  const meta = activity.metadata ?? {};
  const fromVal = meta.from;
  const toVal = meta.to;

  switch (activity.type) {
    case "CREATED":
      return "created this issue";
    case "STATUS_CHANGED": {
      const fromLabel =
        STATUS_LABELS[fromVal as IssueStatus] ?? String(fromVal ?? "Unknown");
      const toLabel =
        STATUS_LABELS[toVal as IssueStatus] ?? String(toVal ?? "Unknown");
      return `changed status from ${fromLabel} to ${toLabel}`;
    }
    case "PRIORITY_CHANGED": {
      const fromLabel =
        PRIORITY_LABELS[fromVal as IssuePriority] ??
        String(fromVal ?? "No priority");
      const toLabel =
        PRIORITY_LABELS[toVal as IssuePriority] ??
        String(toVal ?? "No priority");
      return `changed priority from ${fromLabel} to ${toLabel}`;
    }
    case "ASSIGNEE_CHANGED": {
      const nextName =
        typeof toVal === "string"
          ? membersById.get(toVal)?.name ?? "a teammate"
          : null;
      return nextName ? `assigned to ${nextName}` : "unassigned this issue";
    }
    case "ESTIMATE_CHANGED":
      return toVal !== null && toVal !== undefined
        ? `set estimate to ${String(toVal)} pt${Number(toVal) === 1 ? "" : "s"}`
        : "cleared estimate";
    case "PROJECT_CHANGED":
      return toVal ? "updated project" : "removed from project";
    case "CYCLE_CHANGED":
      return toVal ? "updated cycle" : "removed from cycle";
    case "TITLE_CHANGED":
      return "renamed the issue";
    case "LABELS_UPDATED":
      return "updated labels";
    case "DUE_DATE_CHANGED":
      return toVal ? "updated due date" : "cleared due date";
    case "RELATION_ADDED": {
      const targetId =
        typeof meta.targetIdentifier === "string" ? meta.targetIdentifier : "";
      return targetId ? `linked issue ${targetId}` : "added a relation";
    }
    case "RELATION_REMOVED":
      return "removed an issue relation";
    default:
      return "updated the issue";
  }
}

export function IssueActivitySection({
  issueId,
  currentUserId,
  members,
  enabled,
}: IssueActivitySectionProps) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [commentBody, setCommentBody] = useState("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState("");

  const { data: timeline, isLoading } = useIssueTimeline(issueId, enabled);
  const createComment = useCreateComment();
  const updateComment = useUpdateComment();
  const deleteComment = useDeleteComment();

  const comments = timeline?.comments ?? [];
  const activities = timeline?.activities ?? [];

  const membersById = useMemo(() => {
    const map = new Map<string, WorkspaceMember>();
    for (const m of members) {
      map.set(m.id, m);
    }
    return map;
  }, [members]);

  const mergedItems = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];

    if (filter === "all" || filter === "comments") {
      for (const c of comments) {
        items.push({ kind: "comment", createdAt: c.createdAt, item: c });
      }
    }

    if (filter === "all" || filter === "activity") {
      for (const a of activities) {
        items.push({ kind: "activity", createdAt: a.createdAt, item: a });
      }
    }

    items.sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return items;
  }, [comments, activities, filter]);

  const handleSubmitComment = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed || createComment.isPending) return;
    await createComment.mutateAsync({ issueId, body: trimmed });
    setCommentBody("");
  };

  const handleSaveEdit = async (commentId: string) => {
    const trimmed = editingBody.trim();
    if (!trimmed || updateComment.isPending) return;
    await updateComment.mutateAsync({ issueId, commentId, body: trimmed });
    setEditingCommentId(null);
    setEditingBody("");
  };

  return (
    <div className="space-y-3 border-t border-[var(--border)] pt-4 text-[12px]">
      {/* Header + Filter Pills */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[var(--text-4)]">
          <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Activity</span>
          {comments.length > 0 && (
            <span className="rounded bg-[var(--bg-elev)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-3)]">
              {comments.length}
            </span>
          )}
        </span>

        <div className="flex items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "comments", label: "Comments" },
              { id: "activity", label: "Updates" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-[3px] px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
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

      {/* Timeline Stream */}
      {isLoading ? (
        <div className="flex justify-center py-4 text-[var(--text-4)]">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      ) : mergedItems.length === 0 ? (
        <p className="text-[11px] text-[var(--text-4)] py-1">
          {filter === "comments"
            ? "No comments yet."
            : "No activity recorded yet."}
        </p>
      ) : (
        <div className="space-y-2.5">
          {mergedItems.map((entry) => {
            if (entry.kind === "activity") {
              const act = entry.item;
              const actorName = act.actor?.name || "Someone";
              return (
                <div
                  key={`act-${act.id}`}
                  className="flex items-start gap-2 px-1 py-0.5 text-[11px] text-[var(--text-4)]"
                >
                  <Activity
                    className="mt-0.5 h-3 w-3 shrink-0 text-[var(--text-4)]"
                    strokeWidth={1.5}
                  />
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <span className="font-medium text-[var(--text-3)]">
                      {actorName}
                    </span>{" "}
                    <span>{describeActivity(act, membersById)}</span>
                    <span className="ml-1.5 text-[10px] text-[var(--text-4)]">
                      · {formatRelativeTime(act.createdAt)}
                    </span>
                  </div>
                </div>
              );
            }

            const comment = entry.item;
            const authorName = comment.author?.name || "Unknown";
            const isOwner =
              Boolean(currentUserId) && comment.authorId === currentUserId;
            const isEdited =
              new Date(comment.updatedAt).getTime() -
                new Date(comment.createdAt).getTime() >
              2000;
            const isEditing = editingCommentId === comment.id;

            return (
              <div
                key={`cmt-${comment.id}`}
                className="group rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f59e0b] text-[10px] font-semibold text-[#08090a]">
                      {authorName.charAt(0).toUpperCase()}
                    </span>
                    <span className="truncate text-[12px] font-medium text-[var(--text)]">
                      {authorName}
                    </span>
                    <span className="shrink-0 text-[10px] text-[var(--text-4)]">
                      {formatRelativeTime(comment.createdAt)}
                      {isEdited ? " (edited)" : ""}
                    </span>
                  </div>

                  {isOwner && !isEditing && (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        title="Edit comment"
                        onClick={() => {
                          setEditingCommentId(comment.id);
                          setEditingBody(comment.body);
                        }}
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-2)] cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        title="Delete comment"
                        disabled={deleteComment.isPending}
                        onClick={() =>
                          deleteComment.mutate({
                            issueId,
                            commentId: comment.id,
                          })
                        }
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-4)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-1.5 pt-1">
                    <textarea
                      rows={2}
                      value={editingBody}
                      onChange={(e) => setEditingBody(e.target.value)}
                      className="w-full resize-none rounded border border-[var(--border)] bg-[var(--bg-elev)] p-2 text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentId(null);
                          setEditingBody("");
                        }}
                        className="flex h-6 items-center gap-1 rounded px-2 text-[11px] text-[var(--text-4)] hover:text-[var(--text-2)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        disabled={!editingBody.trim() || updateComment.isPending}
                        onClick={() => handleSaveEdit(comment.id)}
                        className="flex h-6 items-center gap-1 rounded bg-[var(--accent)] px-2 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap break-words pl-7 text-[12px] leading-relaxed text-[var(--text-2)]">
                    {comment.body}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Comment Composer */}
      <form
        onSubmit={handleSubmitComment}
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-2 space-y-2 focus-within:border-[var(--border-strong)]"
      >
        <textarea
          rows={2}
          value={commentBody}
          onChange={(e) => setCommentBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSubmitComment();
            }
          }}
          placeholder="Leave a comment... (Cmd/Ctrl + Enter to post)"
          className="w-full resize-none bg-transparent text-[12px] text-[var(--text)] placeholder:text-[var(--text-4)] focus:outline-none"
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-[var(--text-4)]">
            Live sync enabled
          </span>
          <button
            type="submit"
            disabled={!commentBody.trim() || createComment.isPending}
            className="flex h-6 items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-2.5 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
          >
            {createComment.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Send className="h-3 w-3" strokeWidth={1.5} />
            )}
            <span>Comment</span>
          </button>
        </div>
      </form>
    </div>
  );
}
