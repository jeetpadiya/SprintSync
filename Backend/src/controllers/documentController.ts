import { Response } from "express";
import { and, desc, eq, ilike } from "drizzle-orm";
import { db } from "../db/db.js";
import { documents, users } from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import {
  createDocumentSchema,
  updateDocumentSchema,
} from "../utils/documentSchemas.js";
import {
  WORKSPACE_WRITE_ROLES,
  assertWorkspaceRole,
  resolveWorkspaceAccess,
  uuidSchema,
} from "../utils/rbac.js";
import {
  deleteWorkspaceEmbedding,
  indexDocumentById,
} from "../services/ragService.js";

/**
 * GET /api/documents
 * Lists workspace documents ordered by most recently updated.
 */
export const getDocuments = async (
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

    const { search, creatorId, workspaceId: queryWorkspaceId } = req.query;
    const access = await resolveWorkspaceAccess(
      req.user.id,
      typeof queryWorkspaceId === "string" ? queryWorkspaceId : undefined,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;

    if (!access.workspaceId) {
      return res.status(200).json({ success: true, documents: [] });
    }

    const conditions = [eq(documents.workspaceId, access.workspaceId)];

    if (creatorId && typeof creatorId === "string") {
      conditions.push(eq(documents.creatorId, creatorId));
    }
    if (search && typeof search === "string" && search.trim()) {
      conditions.push(ilike(documents.title, `%${search.trim()}%`));
    }

    const rows = await db
      .select({
        id: documents.id,
        workspaceId: documents.workspaceId,
        teamId: documents.teamId,
        title: documents.title,
        icon: documents.icon,
        creatorId: documents.creatorId,
        updatedBy: documents.updatedBy,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
        creatorName: users.name,
        creatorEmail: users.email,
      })
      .from(documents)
      .leftJoin(users, eq(documents.creatorId, users.id))
      .where(and(...conditions))
      .orderBy(desc(documents.updatedAt));

    const formatted = rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      teamId: row.teamId,
      title: row.title,
      icon: row.icon,
      creatorId: row.creatorId,
      updatedBy: row.updatedBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      creator: row.creatorId
        ? {
            id: row.creatorId,
            name: row.creatorName ?? "Unknown",
            email: row.creatorEmail ?? "",
          }
        : null,
    }));

    return res.status(200).json({
      success: true,
      documents: formatted,
    });
  } catch (error) {
    console.error("Get documents error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching documents",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/documents/:id
 */
export const getDocumentById = async (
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

    const id = req.params.id as string;
    if (!uuidSchema.safeParse(id).success) {
      return res.status(400).json({ error: "Invalid document ID", code: "INVALID_ID" });
    }

    const [doc] = await db
      .select({
        id: documents.id,
        workspaceId: documents.workspaceId,
        teamId: documents.teamId,
        title: documents.title,
        icon: documents.icon,
        content: documents.content,
        creatorId: documents.creatorId,
        updatedBy: documents.updatedBy,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
        creatorName: users.name,
        creatorEmail: users.email,
      })
      .from(documents)
      .leftJoin(users, eq(documents.creatorId, users.id))
      .where(eq(documents.id, id))
      .limit(1);

    if (!doc) {
      return res.status(404).json({
        error: "Document not found",
        code: "DOCUMENT_NOT_FOUND",
      });
    }

    const role = await assertWorkspaceRole(req.user.id, doc.workspaceId, res);
    if (!role) return;

    return res.status(200).json({
      success: true,
      document: {
        ...doc,
        creator: doc.creatorId
          ? {
              id: doc.creatorId,
              name: doc.creatorName ?? "Unknown",
              email: doc.creatorEmail ?? "",
            }
          : null,
      },
    });
  } catch (error) {
    console.error("Get document error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching document",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/documents
 */
export const createDocument = async (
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

    const parseResult = createDocumentSchema.safeParse(req.body ?? {});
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
    const workspaceId = access.workspaceId;

    const [created] = await db
      .insert(documents)
      .values({
        workspaceId,
        teamId: data.teamId ?? null,
        title: data.title,
        icon: data.icon ?? null,
        content: data.content ?? { type: "doc", content: [{ type: "paragraph" }] },
        creatorId: req.user.id,
        updatedBy: req.user.id,
      })
      .returning();

    const [creator] = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    if (created?.id) {
      void indexDocumentById(created.id).catch((err) => {
        console.error("Background document indexing error (create):", err);
      });
    }

    return res.status(201).json({
      success: true,
      document: {
        ...created,
        creator: creator ?? null,
      },
    });
  } catch (error) {
    console.error("Create document error:", error);
    return res.status(500).json({
      error: "Internal server error while creating document",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/documents/:id
 */
export const updateDocument = async (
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

    const id = req.params.id as string;
    if (!uuidSchema.safeParse(id).success) {
      return res.status(400).json({ error: "Invalid document ID", code: "INVALID_ID" });
    }

    const [existing] = await db
      .select({ id: documents.id, workspaceId: documents.workspaceId })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Document not found",
        code: "DOCUMENT_NOT_FOUND",
      });
    }

    const role = await assertWorkspaceRole(
      req.user.id,
      existing.workspaceId,
      res,
      WORKSPACE_WRITE_ROLES
    );
    if (!role) return;

    const parseResult = updateDocumentSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const data = parseResult.data;
    const updateFields: Record<string, unknown> = {
      updatedAt: new Date(),
      updatedBy: req.user.id,
    };

    if (data.title !== undefined) updateFields.title = data.title;
    if (data.teamId !== undefined) updateFields.teamId = data.teamId;
    if (data.icon !== undefined) updateFields.icon = data.icon;
    if (data.content !== undefined) updateFields.content = data.content;

    const [updated] = await db
      .update(documents)
      .set(updateFields)
      .where(eq(documents.id, id))
      .returning();

    if (!updated) {
      return res.status(404).json({
        error: "Document not found",
        code: "DOCUMENT_NOT_FOUND",
      });
    }

    void indexDocumentById(updated.id).catch((err) => {
      console.error("Background document indexing error (update):", err);
    });

    return res.status(200).json({
      success: true,
      document: updated,
    });
  } catch (error) {
    console.error("Update document error:", error);
    return res.status(500).json({
      error: "Internal server error while updating document",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/documents/:id
 */
export const deleteDocument = async (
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

    const id = req.params.id as string;
    if (!uuidSchema.safeParse(id).success) {
      return res.status(400).json({ error: "Invalid document ID", code: "INVALID_ID" });
    }

    const [existing] = await db
      .select({ id: documents.id, workspaceId: documents.workspaceId })
      .from(documents)
      .where(eq(documents.id, id))
      .limit(1);

    if (!existing) {
      return res.status(404).json({
        error: "Document not found",
        code: "DOCUMENT_NOT_FOUND",
      });
    }

    const role = await assertWorkspaceRole(
      req.user.id,
      existing.workspaceId,
      res,
      WORKSPACE_WRITE_ROLES
    );
    if (!role) return;

    await db.delete(documents).where(eq(documents.id, id));

    void deleteWorkspaceEmbedding(
      existing.workspaceId,
      "DOCUMENT",
      existing.id
    ).catch((err) => {
      console.error("Background document embedding delete error:", err);
    });

    return res.status(200).json({
      success: true,
      message: "Document deleted",
    });
  } catch (error) {
    console.error("Delete document error:", error);
    return res.status(500).json({
      error: "Internal server error while deleting document",
      code: "INTERNAL_ERROR",
    });
  }
};
