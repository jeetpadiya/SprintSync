import { Response } from "express";
import { and, desc, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import {
  savedViews,
  SavedViewFilterConfig,
  users,
} from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import { emitWorkspaceEvent, getSourceSocketId } from "../socket.js";
import {
  WORKSPACE_WRITE_ROLES,
  assertWorkspaceRole,
  resolveWorkspaceAccess,
  uuidSchema,
} from "../utils/rbac.js";

const statusEnum = z.enum([
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "CANCELED",
]);

const priorityEnum = z.enum([
  "NO_PRIORITY",
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
]);

const savedViewFiltersSchema = z
  .object({
    statuses: z.array(statusEnum).max(6).optional(),
    priorities: z.array(priorityEnum).max(5).optional(),
    teamIds: z.array(z.string().uuid()).max(20).optional(),
    assigneeIds: z.array(z.string().uuid()).max(50).optional(),
    labelIds: z.array(z.string().uuid()).max(30).optional(),
    projectIds: z.array(z.string().uuid()).max(20).optional(),
    unassignedOnly: z.boolean().optional(),
    searchQuery: z.string().trim().max(120).optional(),
    sortBy: z.enum(["updatedAt", "createdAt", "priority", "status"]).optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
  })
  .default({});

const createViewSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  name: z
    .string()
    .trim()
    .min(1, "View name is required")
    .max(120, "View name must not exceed 120 characters"),
  description: z.string().trim().max(500).nullable().optional(),
  visibility: z.enum(["WORKSPACE", "PERSONAL"]).default("WORKSPACE"),
  filters: savedViewFiltersSchema,
});

const updateViewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "View name cannot be empty")
    .max(120, "View name must not exceed 120 characters")
    .optional(),
  description: z.string().trim().max(500).nullable().optional(),
  visibility: z.enum(["WORKSPACE", "PERSONAL"]).optional(),
  filters: savedViewFiltersSchema.optional(),
});

/**
 * Normalizes optional arrays and clears empty filter keys before persistence.
 */
function sanitizeFilters(
  raw: z.infer<typeof savedViewFiltersSchema> | undefined
): SavedViewFilterConfig {
  if (!raw) return {};
  const cleaned: SavedViewFilterConfig = {};
  if (raw.statuses && raw.statuses.length > 0) cleaned.statuses = raw.statuses;
  if (raw.priorities && raw.priorities.length > 0) cleaned.priorities = raw.priorities;
  if (raw.teamIds && raw.teamIds.length > 0) cleaned.teamIds = raw.teamIds;
  if (raw.assigneeIds && raw.assigneeIds.length > 0 && !raw.unassignedOnly) {
    cleaned.assigneeIds = raw.assigneeIds;
  }
  if (raw.labelIds && raw.labelIds.length > 0) cleaned.labelIds = raw.labelIds;
  if (raw.projectIds && raw.projectIds.length > 0) cleaned.projectIds = raw.projectIds;
  if (raw.unassignedOnly) cleaned.unassignedOnly = true;
  if (raw.searchQuery && raw.searchQuery.trim()) {
    cleaned.searchQuery = raw.searchQuery.trim();
  }
  if (raw.sortBy) cleaned.sortBy = raw.sortBy;
  if (raw.sortOrder) cleaned.sortOrder = raw.sortOrder;
  return cleaned;
}

/**
 * GET /api/views
 * Lists shared workspace views and personal views created by the requesting user.
 */
export const getViews = async (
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
      return res.status(200).json({ success: true, views: [] });
    }

    const rows = await db
      .select({
        id: savedViews.id,
        workspaceId: savedViews.workspaceId,
        creatorId: savedViews.creatorId,
        name: savedViews.name,
        description: savedViews.description,
        visibility: savedViews.visibility,
        filters: savedViews.filters,
        createdAt: savedViews.createdAt,
        updatedAt: savedViews.updatedAt,
        creator: {
          id: users.id,
          name: users.name,
          email: users.email,
        },
      })
      .from(savedViews)
      .leftJoin(users, eq(users.id, savedViews.creatorId))
      .where(
        and(
          eq(savedViews.workspaceId, access.workspaceId),
          or(
            eq(savedViews.visibility, "WORKSPACE"),
            eq(savedViews.creatorId, req.user.id)
          )
        )
      )
      .orderBy(desc(savedViews.updatedAt));

    return res.status(200).json({
      success: true,
      views: rows,
    });
  } catch (error) {
    console.error("Get views error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching saved views",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/views
 * Creates a persistent saved view in the active workspace (ADMIN or MEMBER).
 */
export const createView = async (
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

    const parseResult = createViewSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const data = parseResult.data;
    const access = await resolveWorkspaceAccess(
      req.user.id,
      data.workspaceId,
      res,
      { allowedRoles: WORKSPACE_WRITE_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const [created] = await db
      .insert(savedViews)
      .values({
        workspaceId: access.workspaceId,
        creatorId: req.user.id,
        name: data.name,
        description: data.description ?? null,
        visibility: data.visibility,
        filters: sanitizeFilters(data.filters),
      })
      .returning();

    const [creator] = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    if (data.visibility === "WORKSPACE") {
      emitWorkspaceEvent(access.workspaceId, "view:changed", {
        workspaceId: access.workspaceId,
        viewId: created?.id,
        action: "created",
        sourceSocketId: getSourceSocketId(req),
      });
    }

    return res.status(201).json({
      success: true,
      view: {
        ...created,
        creator: creator ?? null,
      },
    });
  } catch (error) {
    console.error("Create view error:", error);
    return res.status(500).json({
      error: "Internal server error while creating saved view",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/views/:id
 * Updates a saved view. Personal views require the creator; shared views require creator or ADMIN.
 */
export const updateView = async (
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
      return res.status(400).json({ error: "Invalid view ID", code: "INVALID_ID" });
    }

    const parseResult = updateViewSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const [existing] = await db
      .select()
      .from(savedViews)
      .where(eq(savedViews.id, id))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Saved view not found",
        code: "VIEW_NOT_FOUND",
      });
    }

    const role = await assertWorkspaceRole(
      req.user.id,
      existing.workspaceId,
      res,
      WORKSPACE_WRITE_ROLES
    );
    if (!role) return;

    const isCreator = existing.creatorId === req.user.id;
    const canModifyShared = existing.visibility === "WORKSPACE" && role === "ADMIN";
    if (!isCreator && !canModifyShared) {
      return res.status(403).json({
        error: "Only the view creator or a workspace admin can edit this view",
        code: "FORBIDDEN",
      });
    }

    const data = parseResult.data;
    const updateFields: {
      name?: string;
      description?: string | null;
      visibility?: string;
      filters?: SavedViewFilterConfig;
      updatedAt: Date;
    } = {
      updatedAt: new Date(),
    };

    if (data.name !== undefined) updateFields.name = data.name;
    if (data.description !== undefined) updateFields.description = data.description;
    if (data.visibility !== undefined) updateFields.visibility = data.visibility;
    if (data.filters !== undefined) {
      updateFields.filters = sanitizeFilters(data.filters);
    }

    const [updated] = await db
      .update(savedViews)
      .set(updateFields)
      .where(eq(savedViews.id, id))
      .returning();

    const [creator] = updated?.creatorId
      ? await db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(eq(users.id, updated.creatorId))
          .limit(1)
      : [null];

    emitWorkspaceEvent(existing.workspaceId, "view:changed", {
      workspaceId: existing.workspaceId,
      viewId: existing.id,
      action: "updated",
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      view: {
        ...updated,
        creator: creator ?? null,
      },
    });
  } catch (error) {
    console.error("Update view error:", error);
    return res.status(500).json({
      error: "Internal server error while updating saved view",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/views/:id
 * Deletes a saved view. Personal views require the creator; shared views require creator or ADMIN.
 */
export const deleteView = async (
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
      return res.status(400).json({ error: "Invalid view ID", code: "INVALID_ID" });
    }

    const [existing] = await db
      .select()
      .from(savedViews)
      .where(eq(savedViews.id, id))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Saved view not found",
        code: "VIEW_NOT_FOUND",
      });
    }

    const role = await assertWorkspaceRole(
      req.user.id,
      existing.workspaceId,
      res,
      WORKSPACE_WRITE_ROLES
    );
    if (!role) return;

    const isCreator = existing.creatorId === req.user.id;
    const canDeleteShared = existing.visibility === "WORKSPACE" && role === "ADMIN";
    if (!isCreator && !canDeleteShared) {
      return res.status(403).json({
        error: "Only the view creator or a workspace admin can delete this view",
        code: "FORBIDDEN",
      });
    }

    await db.delete(savedViews).where(eq(savedViews.id, id));

    emitWorkspaceEvent(existing.workspaceId, "view:changed", {
      workspaceId: existing.workspaceId,
      viewId: existing.id,
      action: "deleted",
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      message: "Saved view deleted successfully",
    });
  } catch (error) {
    console.error("Delete view error:", error);
    return res.status(500).json({
      error: "Internal server error while deleting saved view",
      code: "INTERNAL_ERROR",
    });
  }
};
