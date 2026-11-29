import { Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db/db.js";
import { labels } from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import { resolveWorkspaceAccess } from "../utils/rbac.js";

const DEFAULT_LABELS = [
  { name: "Bug", color: "#eb5757" },
  { name: "Feature", color: "#5e6ad2" },
  { name: "Improvement", color: "#4cb782" },
  { name: "Documentation", color: "#f2c94c" },
];

/**
 * GET /api/labels
 * Retrieves all labels for the active workspace, initializing default labels if none exist.
 */
export const getLabels = async (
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
      return res.status(200).json({ success: true, labels: [] });
    }

    let labelList = await db
      .select()
      .from(labels)
      .where(eq(labels.workspaceId, access.workspaceId));

    if (labelList.length === 0 && access.role !== "GUEST") {
      const inserted = await db
        .insert(labels)
        .values(
          DEFAULT_LABELS.map((l) => ({
            workspaceId: access.workspaceId!,
            name: l.name,
            color: l.color,
          }))
        )
        .returning();
      labelList = inserted;
    }

    return res.status(200).json({
      success: true,
      labels: labelList,
    });
  } catch (error) {
    console.error("Get labels error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching labels",
      code: "INTERNAL_ERROR",
    });
  }
};
