import { inArray } from "drizzle-orm";
import { db } from "../db/db.js";
import { notifications, users } from "../db/schema.js";
import { emitUserEvent } from "../socket.js";
import {
  NormalizedUserPreferences,
  normalizeUserPreferences,
} from "../utils/settingsDefaults.js";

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

function isNotificationAllowed(
  type: NotificationType,
  prefs: NormalizedUserPreferences
): boolean {
  switch (type) {
    case "ISSUE_ASSIGNED":
      return prefs.notifications.assignments;
    case "ISSUE_MENTIONED":
      return prefs.notifications.mentions;
    case "ISSUE_STATUS_CHANGED":
      return prefs.notifications.statusChanges;
    case "ISSUE_COMMENT":
      return prefs.notifications.comments;
    case "PR_LINKED":
    case "PR_MERGED":
      return true;
    default:
      return true;
  }
}

/**
 * Inserts notifications (respecting recipient notification preferences, skipping self/duplicates)
 * and pushes live events.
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

  const uniqueEntries = Array.from(deduped.values());
  if (uniqueEntries.length === 0) return;

  try {
    const recipientIds = Array.from(
      new Set(uniqueEntries.map((e) => e.recipientId))
    );
    const recipientRows = await db
      .select({ id: users.id, preferences: users.preferences })
      .from(users)
      .where(inArray(users.id, recipientIds));

    const prefsByUser = new Map<string, NormalizedUserPreferences>();
    for (const row of recipientRows) {
      prefsByUser.set(row.id, normalizeUserPreferences(row.preferences));
    }

    const values = uniqueEntries.filter((entry) => {
      const prefs = prefsByUser.get(entry.recipientId);
      if (!prefs) return true;
      return isNotificationAllowed(entry.type, prefs);
    });

    if (values.length === 0) return;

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
