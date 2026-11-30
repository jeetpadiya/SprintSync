import { Response } from "express";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import {
  issueActivities,
  issueComments,
  issues,
  users,
  workspaceMembers,
} from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import { createCommentSchema, updateCommentSchema } from "../utils/issueSchemas.js";
import { emitWorkspaceEvent, getSourceSocketId } from "../socket.js";
import {
  CreateNotificationInput,
  createNotifications,
} from "../services/notificationService.js";
import {
  deleteWorkspaceEmbedding,
  upsertWorkspaceEmbedding,
} from "../services/ragService.js";

const uuidParamSchema = z.string().uuid();

interface AuthorizedIssueRow {
  id: string;
  workspaceId: string;
  identifier: string;
  title: string;
  assigneeId: string | null;
  creatorId: string | null;
}

async function resolveAuthorizedIssue(
  issueId: string,
  userId: string,
  res: Response
): Promise<AuthorizedIssueRow | null> {
  if (!uuidParamSchema.safeParse(issueId).success) {
    res.status(400).json({ error: "Invalid issue ID", code: "INVALID_ID" });
    return null;
  }

  const [issueRow] = await db
    .select({
      id: issues.id,
      workspaceId: issues.workspaceId,
      identifier: issues.identifier,
      title: issues.title,
      assigneeId: issues.assigneeId,
      creatorId: issues.creatorId,
    })
    .from(issues)
    .where(eq(issues.id, issueId))
    .limit(1);

  if (!issueRow) {
    res.status(404).json({ error: "Issue not found", code: "ISSUE_NOT_FOUND" });
    return null;
  }

  const [membership] = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, issueRow.workspaceId),
        eq(workspaceMembers.userId, userId)
      )
    )
    .limit(1);

  if (!membership) {
    res.status(403).json({
      error: "You do not have access to this workspace",
      code: "FORBIDDEN",
    });
    return null;
  }

  return issueRow;
}

export interface ActivityEntryInput {
  issueId: string;
  actorId: string | null;
  type: string;
  metadata?: Record<string, unknown>;
}

/**
 * Persists one or more activity log entries for an issue without failing the parent request.
 */
export async function recordIssueActivities(
  entries: ActivityEntryInput[]
): Promise<void> {
  if (entries.length === 0) return;
  try {
    await db.insert(issueActivities).values(
      entries.map((entry) => ({
        issueId: entry.issueId,
        actorId: entry.actorId,
        type: entry.type,
        metadata: entry.metadata ?? null,
      }))
    );
  } catch (error) {
    console.error("Failed to record issue activity:", error);
  }
}

/**
 * GET /api/issues/:id/comments
 * Returns both comments and activity timeline events for an issue.
 */
export const getIssueTimeline = async (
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

    const issue = await resolveAuthorizedIssue(
      String(req.params.id),
      req.user.id,
      res
    );
    if (!issue) return;

    const [commentRows, activityRows] = await Promise.all([
      db
        .select({
          id: issueComments.id,
          issueId: issueComments.issueId,
          body: issueComments.body,
          createdAt: issueComments.createdAt,
          updatedAt: issueComments.updatedAt,
          authorId: issueComments.authorId,
          authorName: users.name,
          authorEmail: users.email,
          authorAvatarUrl: users.avatarUrl,
        })
        .from(issueComments)
        .leftJoin(users, eq(users.id, issueComments.authorId))
        .where(eq(issueComments.issueId, issue.id))
        .orderBy(asc(issueComments.createdAt)),

      db
        .select({
          id: issueActivities.id,
          issueId: issueActivities.issueId,
          type: issueActivities.type,
          metadata: issueActivities.metadata,
          createdAt: issueActivities.createdAt,
          actorId: issueActivities.actorId,
          actorName: users.name,
          actorEmail: users.email,
          actorAvatarUrl: users.avatarUrl,
        })
        .from(issueActivities)
        .leftJoin(users, eq(users.id, issueActivities.actorId))
        .where(eq(issueActivities.issueId, issue.id))
        .orderBy(asc(issueActivities.createdAt)),
    ]);

    return res.status(200).json({
      success: true,
      comments: commentRows.map((c) => ({
        id: c.id,
        issueId: c.issueId,
        body: c.body,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        authorId: c.authorId,
        author: c.authorId
          ? {
              id: c.authorId,
              name: c.authorName || "Unknown",
              email: c.authorEmail || "",
              avatarUrl: c.authorAvatarUrl ?? null,
            }
          : null,
      })),
      activities: activityRows.map((a) => ({
        id: a.id,
        issueId: a.issueId,
        type: a.type,
        metadata: (a.metadata as Record<string, unknown> | null) ?? null,
        createdAt: a.createdAt,
        actorId: a.actorId,
        actor: a.actorId
          ? {
              id: a.actorId,
              name: a.actorName || "Someone",
              email: a.actorEmail || "",
              avatarUrl: a.actorAvatarUrl ?? null,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Get issue timeline error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching issue timeline",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/issues/:id/comments
 * Adds a comment to an issue and broadcasts via Socket.io.
 */
export const createIssueComment = async (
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

    const issue = await resolveAuthorizedIssue(
      String(req.params.id),
      req.user.id,
      res
    );
    if (!issue) return;

    const parseResult = createCommentSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const [created] = await db
      .insert(issueComments)
      .values({
        issueId: issue.id,
        authorId: req.user.id,
        body: parseResult.data.body,
      })
      .returning();

    if (!created) {
      return res.status(500).json({
        error: "Failed to create comment",
        code: "INTERNAL_ERROR",
      });
    }

    const [author] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    const populated = {
      id: created.id,
      issueId: created.issueId,
      body: created.body,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      authorId: created.authorId,
      author: author ?? null,
    };

    emitWorkspaceEvent(issue.workspaceId, "issue:comment_changed", {
      workspaceId: issue.workspaceId,
      issueId: issue.id,
      commentId: created.id,
      action: "created",
      actorId: req.user.id,
      sourceSocketId: getSourceSocketId(req),
    });

    // Notify @mentioned workspace members + issue assignee/creator
    const notifEntries: CreateNotificationInput[] = [];
    const snippet =
      created.body.length > 140
        ? `${created.body.slice(0, 137)}...`
        : created.body;

    const lowerBody = created.body.toLowerCase();
    const mentionedIds = new Set<string>();

    if (lowerBody.includes("@")) {
      const wsUsers = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(workspaceMembers)
        .innerJoin(users, eq(users.id, workspaceMembers.userId))
        .where(eq(workspaceMembers.workspaceId, issue.workspaceId));

      for (const m of wsUsers) {
        if (m.id === req.user.id) continue;
        const firstName = m.name.split(/\s+/)[0]?.toLowerCase();
        const fullName = m.name.toLowerCase();
        const emailHandle = m.email.split("@")[0]?.toLowerCase();
        if (
          (firstName && lowerBody.includes(`@${firstName}`)) ||
          lowerBody.includes(`@${fullName}`) ||
          (emailHandle && lowerBody.includes(`@${emailHandle}`))
        ) {
          mentionedIds.add(m.id);
          notifEntries.push({
            workspaceId: issue.workspaceId,
            recipientId: m.id,
            actorId: req.user.id,
            issueId: issue.id,
            type: "ISSUE_MENTIONED",
            title: `${issue.identifier} · ${issue.title}`,
            body: `Mentioned you: "${snippet}"`,
            metadata: { issueIdentifier: issue.identifier, commentId: created.id },
          });
        }
      }
    }

    const participants = [issue.assigneeId, issue.creatorId];
    for (const participantId of participants) {
      if (
        !participantId ||
        participantId === req.user.id ||
        mentionedIds.has(participantId)
      ) {
        continue;
      }
      notifEntries.push({
        workspaceId: issue.workspaceId,
        recipientId: participantId,
        actorId: req.user.id,
        issueId: issue.id,
        type: "ISSUE_COMMENT",
        title: `${issue.identifier} · ${issue.title}`,
        body: `Commented: "${snippet}"`,
        metadata: { issueIdentifier: issue.identifier, commentId: created.id },
      });
    }

    await createNotifications(notifEntries);

    void upsertWorkspaceEmbedding({
      workspaceId: issue.workspaceId,
      sourceType: "COMMENT",
      sourceId: created.id,
      title: `Comment on ${issue.identifier}`,
      contentText: created.body,
      metadata: {
        issueId: issue.id,
        identifier: issue.identifier,
      },
    }).catch((err) => {
      console.error("Background comment indexing error (create):", err);
    });

    return res.status(201).json({
      success: true,
      comment: populated,
    });
  } catch (error) {
    console.error("Create issue comment error:", error);
    return res.status(500).json({
      error: "Internal server error while posting comment",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/issues/:id/comments/:commentId
 * Updates a comment authored by the requesting user.
 */
export const updateIssueComment = async (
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

    const issue = await resolveAuthorizedIssue(
      String(req.params.id),
      req.user.id,
      res
    );
    if (!issue) return;

    const commentId = String(req.params.commentId);
    if (!uuidParamSchema.safeParse(commentId).success) {
      return res.status(400).json({ error: "Invalid comment ID", code: "INVALID_ID" });
    }

    const parseResult = updateCommentSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const [existing] = await db
      .select()
      .from(issueComments)
      .where(and(eq(issueComments.id, commentId), eq(issueComments.issueId, issue.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Comment not found",
        code: "COMMENT_NOT_FOUND",
      });
    }

    if (existing.authorId !== req.user.id) {
      return res.status(403).json({
        error: "You can only edit your own comments",
        code: "FORBIDDEN",
      });
    }

    const [updated] = await db
      .update(issueComments)
      .set({
        body: parseResult.data.body,
        updatedAt: new Date(),
      })
      .where(eq(issueComments.id, commentId))
      .returning();

    emitWorkspaceEvent(issue.workspaceId, "issue:comment_changed", {
      workspaceId: issue.workspaceId,
      issueId: issue.id,
      commentId,
      action: "updated",
      actorId: req.user.id,
      sourceSocketId: getSourceSocketId(req),
    });

    if (updated) {
      void upsertWorkspaceEmbedding({
        workspaceId: issue.workspaceId,
        sourceType: "COMMENT",
        sourceId: updated.id,
        title: `Comment on ${issue.identifier}`,
        contentText: updated.body,
        metadata: {
          issueId: issue.id,
          identifier: issue.identifier,
        },
      }).catch((err) => {
        console.error("Background comment indexing error (update):", err);
      });
    }

    return res.status(200).json({
      success: true,
      comment: updated,
    });
  } catch (error) {
    console.error("Update issue comment error:", error);
    return res.status(500).json({
      error: "Internal server error while updating comment",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/issues/:id/comments/:commentId
 * Deletes a comment authored by the requesting user.
 */
export const deleteIssueComment = async (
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

    const issue = await resolveAuthorizedIssue(
      String(req.params.id),
      req.user.id,
      res
    );
    if (!issue) return;

    const commentId = String(req.params.commentId);
    if (!uuidParamSchema.safeParse(commentId).success) {
      return res.status(400).json({ error: "Invalid comment ID", code: "INVALID_ID" });
    }

    const [existing] = await db
      .select({ id: issueComments.id, authorId: issueComments.authorId })
      .from(issueComments)
      .where(and(eq(issueComments.id, commentId), eq(issueComments.issueId, issue.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Comment not found",
        code: "COMMENT_NOT_FOUND",
      });
    }

    if (existing.authorId !== req.user.id) {
      return res.status(403).json({
        error: "You can only delete your own comments",
        code: "FORBIDDEN",
      });
    }

    await db.delete(issueComments).where(eq(issueComments.id, commentId));

    void deleteWorkspaceEmbedding(
      issue.workspaceId,
      "COMMENT",
      commentId
    ).catch((err) => {
      console.error("Background comment embedding delete error:", err);
    });

    emitWorkspaceEvent(issue.workspaceId, "issue:comment_changed", {
      workspaceId: issue.workspaceId,
      issueId: issue.id,
      commentId,
      action: "deleted",
      actorId: req.user.id,
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      message: "Comment deleted",
    });
  } catch (error) {
    console.error("Delete issue comment error:", error);
    return res.status(500).json({
      error: "Internal server error while deleting comment",
      code: "INTERNAL_ERROR",
    });
  }
};
