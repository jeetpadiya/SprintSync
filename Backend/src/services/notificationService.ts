import { db } from "../db/db.js";
import { notifications } from "../db/schema.js";
import { emitUserEvent } from "../socket.js";

export type NotificationType =
  | "ISSUE_ASSIGNED"
  | "ISSUE_STATUS_CHANGED"
  | "ISSUE_COMMENT"
  | "ISSUE_MENTIONED"
  | "PR_LINKED"
  | "PR_MERGED";

export interface CreateNotificationInput {
  workspaceId: string;
  recipientId: string;
  actorId?: string | null;
  issueId?: string | null;
  type: NotificationType;
  title: string;
  body?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Inserts notifications (skipping self-notifications and duplicates) and pushes live events.
 */
export async function createNotifications(
  entries: CreateNotificationInput[]
): Promise<void> {
  const deduped = new Map<string, CreateNotificationInput>();

  for (const entry of entries) {
    if (!entry.recipientId) continue;
    if (entry.actorId && entry.recipientId === entry.actorId) continue;

    const key = `${entry.recipientId}:${entry.type}:${entry.issueId ?? ""}`;
    if (!deduped.has(key)) {
      deduped.set(key, entry);
    }
  }

  const values = Array.from(deduped.values());
  if (values.length === 0) return;

  try {
    const inserted = await db
      .insert(notifications)
      .values(
        values.map((v) => ({
          workspaceId: v.workspaceId,
          recipientId: v.recipientId,
          actorId: v.actorId ?? null,
          issueId: v.issueId ?? null,
          type: v.type,
          title: v.title.slice(0, 255),
          body: v.body ?? null,
          metadata: v.metadata ?? null,
        }))
      )
      .returning({
        id: notifications.id,
        workspaceId: notifications.workspaceId,
        recipientId: notifications.recipientId,
      });

    for (const row of inserted) {
      emitUserEvent(row.recipientId, "notification:created", {
        workspaceId: row.workspaceId,
        notificationId: row.id,
      });
    }
  } catch (error) {
    console.error("Failed to create notifications:", error);
  }
}
