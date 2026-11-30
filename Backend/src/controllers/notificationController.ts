import { Response } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import { issues, notifications, users } from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import { resolveWorkspaceAccess, uuidSchema } from "../utils/rbac.js";
import { emitUserEvent } from "../socket.js";

const updateNotificationSchema = z.object({
  isRead: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

/**
 * GET /api/notifications
 * Lists notifications for the requesting user in their active workspace.
 */
export const getNotifications = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;

    if (!access.workspaceId) {
      return res.status(200).json({
        success: true,
        notifications: [],
        unreadCount: 0,
      });
    }

    const filter =
      typeof req.query.filter === "string" ? req.query.filter : "all";

    const conditions = [
      eq(notifications.workspaceId, access.workspaceId),
      eq(notifications.recipientId, req.user.id),
    ];

    if (filter === "archived") {
      conditions.push(eq(notifications.isArchived, true));
    } else if (filter === "unread") {
      conditions.push(eq(notifications.isArchived, false));
      conditions.push(eq(notifications.isRead, false));
    } else {
      conditions.push(eq(notifications.isArchived, false));
    }

    const [rows, unreadRows] = await Promise.all([
      db
        .select({
          id: notifications.id,
          workspaceId: notifications.workspaceId,
          recipientId: notifications.recipientId,
          actorId: notifications.actorId,
          issueId: notifications.issueId,
          type: notifications.type,
          title: notifications.title,
          body: notifications.body,
          metadata: notifications.metadata,
          isRead: notifications.isRead,
          isArchived: notifications.isArchived,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
          actorName: users.name,
          actorEmail: users.email,
          actorAvatarUrl: users.avatarUrl,
          issueIdentifier: issues.identifier,
          issueTitle: issues.title,
          issueStatus: issues.status,
          issuePriority: issues.priority,
        })
        .from(notifications)
        .leftJoin(users, eq(users.id, notifications.actorId))
        .leftJoin(issues, eq(issues.id, notifications.issueId))
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt))
        .limit(100),

      db
        .select({ count: sql<number>`count(${notifications.id})::int` })
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, access.workspaceId),
            eq(notifications.recipientId, req.user.id),
            eq(notifications.isArchived, false),
            eq(notifications.isRead, false)
          )
        ),
    ]);

    return res.status(200).json({
      success: true,
      unreadCount: Number(unreadRows[0]?.count ?? 0),
      notifications: rows.map((row) => ({
        id: row.id,
        workspaceId: row.workspaceId,
        recipientId: row.recipientId,
        actorId: row.actorId,
        issueId: row.issueId,
        type: row.type,
        title: row.title,
        body: row.body,
        metadata: (row.metadata as Record<string, unknown> | null) ?? null,
        isRead: row.isRead,
        isArchived: row.isArchived,
        readAt: row.readAt,
        createdAt: row.createdAt,
        actor: row.actorId
          ? {
              id: row.actorId,
              name: row.actorName || "Teammate",
              email: row.actorEmail || "",
              avatarUrl: row.actorAvatarUrl ?? null,
            }
          : null,
        issue: row.issueId
          ? {
              id: row.issueId,
              identifier: row.issueIdentifier || "",
              title: row.issueTitle || "",
              status: row.issueStatus || "TODO",
              priority: row.issuePriority || "NO_PRIORITY",
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Get notifications error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching notifications",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/notifications/read-all
 * Marks all active notifications for the requesting user in the workspace as read.
 */
export const markAllNotificationsRead = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof req.body?.workspaceId === "string"
        ? req.body.workspaceId
        : undefined,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;
    if (!access.workspaceId) {
      return res.status(200).json({ success: true });
    }

    await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(notifications.workspaceId, access.workspaceId),
          eq(notifications.recipientId, req.user.id),
          eq(notifications.isArchived, false),
          eq(notifications.isRead, false)
        )
      );

    emitUserEvent(req.user.id, "notification:updated", {
      workspaceId: access.workspaceId,
    });

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
    });
  } catch (error) {
    console.error("Mark all notifications read error:", error);
    return res.status(500).json({
      error: "Internal server error while updating notifications",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/notifications/archive-all
 * Archives all notifications for the requesting user in the workspace.
 */
export const archiveAllNotifications = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof req.body?.workspaceId === "string"
        ? req.body.workspaceId
        : undefined,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;
    if (!access.workspaceId) {
      return res.status(200).json({ success: true });
    }

    await db
      .update(notifications)
      .set({ isArchived: true, isRead: true, readAt: new Date() })
      .where(
        and(
          eq(notifications.workspaceId, access.workspaceId),
          eq(notifications.recipientId, req.user.id),
          eq(notifications.isArchived, false)
        )
      );

    emitUserEvent(req.user.id, "notification:updated", {
      workspaceId: access.workspaceId,
    });

    return res.status(200).json({
      success: true,
      message: "All notifications archived",
    });
  } catch (error) {
    console.error("Archive all notifications error:", error);
    return res.status(500).json({
      error: "Internal server error while archiving notifications",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/notifications/:id
 * Marks a single notification read/unread or archived/unarchived.
 */
export const updateNotification = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const id = String(req.params.id);
    if (!uuidSchema.safeParse(id).success) {
      return res.status(400).json({ error: "Invalid notification ID", code: "INVALID_ID" });
    }

    const parseResult = updateNotificationSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
      });
    }

    const data = parseResult.data;
    const updateFields: Record<string, unknown> = {};
    if (data.isRead !== undefined) {
      updateFields.isRead = data.isRead;
      updateFields.readAt = data.isRead ? new Date() : null;
    }
    if (data.isArchived !== undefined) {
      updateFields.isArchived = data.isArchived;
      if (data.isArchived && data.isRead === undefined) {
        updateFields.isRead = true;
        updateFields.readAt = new Date();
      }
    }

    const [updated] = await db
      .update(notifications)
      .set(updateFields)
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.recipientId, req.user.id)
        )
      )
      .returning();

    if (!updated) {
      return res.status(404).json({
        error: "Notification not found",
        code: "NOTIFICATION_NOT_FOUND",
      });
    }

    emitUserEvent(req.user.id, "notification:updated", {
      workspaceId: updated.workspaceId,
    });

    return res.status(200).json({
      success: true,
      notification: updated,
    });
  } catch (error) {
    console.error("Update notification error:", error);
    return res.status(500).json({
      error: "Internal server error while updating notification",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/notifications/:id
 * Deletes a single notification owned by the requesting user.
 */
export const deleteNotification = async (
  req: AuthRequest,
  res: Response
): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const id = String(req.params.id);
    if (!uuidSchema.safeParse(id).success) {
      return res.status(400).json({ error: "Invalid notification ID", code: "INVALID_ID" });
    }

    const [deleted] = await db
      .delete(notifications)
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.recipientId, req.user.id)
        )
      )
      .returning({
        id: notifications.id,
        workspaceId: notifications.workspaceId,
      });

    if (!deleted) {
      return res.status(404).json({
        error: "Notification not found",
        code: "NOTIFICATION_NOT_FOUND",
      });
    }

    emitUserEvent(req.user.id, "notification:updated", {
      workspaceId: deleted.workspaceId,
    });

    return res.status(200).json({
      success: true,
      message: "Notification deleted",
    });
  } catch (error) {
    console.error("Delete notification error:", error);
    return res.status(500).json({
      error: "Internal server error while deleting notification",
      code: "INTERNAL_ERROR",
    });
  }
};
