import { Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/db.js";
import {
  workspaces,
  workspaceMembers,
  workspaceInvitations,
  teams,
  teamMembers,
  users,
} from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import {
  createWorkspaceSchema,
  inviteTeammatesSchema,
  updateWorkspaceMemberRoleSchema,
  updateWorkspaceSettingsSchema,
} from "../utils/workspaceSchemas.js";
import {
  WORKSPACE_ADMIN_ROLES,
  resolveWorkspaceAccess,
  uuidSchema,
} from "../utils/rbac.js";
import { sendWorkspaceInvitationEmail } from "../services/emailService.js";
import { normalizeWorkspaceSettings } from "../utils/settingsDefaults.js";
import { emitWorkspaceEvent, getSourceSocketId } from "../socket.js";

/**
 * GET /api/workspaces
 * Retrieves all workspaces the requesting user is a member of
 */
export const getUserWorkspaces = async (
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

    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        region: workspaces.region,
        logoUrl: workspaces.logoUrl,
        role: workspaceMembers.role,
        joinedAt: workspaceMembers.joinedAt,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, req.user.id));

    return res.status(200).json({
      success: true,
      workspaces: userWorkspaces,
    });
  } catch (error) {
    console.error("Get user workspaces error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching workspaces",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/workspaces
 * Creates a new workspace and sets the requesting user as ADMIN
 */
export const createWorkspace = async (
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

    const parseResult = createWorkspaceSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { name, slug, region } = parseResult.data;

    // Check slug uniqueness
    const existing = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.slug, slug))
      .limit(1);

    if (existing.length > 0) {
      return res.status(409).json({
        error: "This workspace URL is already taken. Please choose another.",
        code: "SLUG_TAKEN",
      });
    }

    // Insert workspace
    const [newWorkspace] = await db
      .insert(workspaces)
      .values({
        name,
        slug,
        region,
      })
      .returning();

    if (!newWorkspace) {
      return res.status(500).json({
        error: "Failed to create workspace",
        code: "CREATION_FAILED",
      });
    }

    // Add user as admin member
    await db.insert(workspaceMembers).values({
      workspaceId: newWorkspace.id,
      userId: req.user.id,
      role: "ADMIN",
    });

    return res.status(201).json({
      success: true,
      message: "Workspace created successfully",
      workspace: newWorkspace,
    });
  } catch (error) {
    console.error("Workspace creation error:", error);
    return res.status(500).json({
      error: "Internal server error while creating workspace",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/workspaces/invite
 * Invites teammates to a workspace
 */
export const inviteTeammates = async (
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

    const parseResult = inviteTeammatesSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    let { emails, workspaceId, role } = parseResult.data;

    // Only workspace ADMINs can invite teammates
    const access = await resolveWorkspaceAccess(
      req.user.id,
      workspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;
    workspaceId = access.workspaceId;

    // Persist invitations
    const normalizedEmails = Array.from(
      new Set(emails.map((email) => email.trim().toLowerCase()))
    );

    const invitationRows = normalizedEmails.map((email) => ({
      workspaceId: workspaceId!,
      email,
      role,
      invitedBy: req.user!.id,
    }));

    await db.insert(workspaceInvitations).values(invitationRows);

    // Resolve workspace + inviter metadata for email templates
    const [workspace] = await db
      .select({ name: workspaces.name, slug: workspaces.slug })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId!))
      .limit(1);

    const [inviter] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    let emailsSent = 0;
    let emailsFailed = 0;

    if (workspace) {
      const results = await Promise.all(
        normalizedEmails.map((to) =>
          sendWorkspaceInvitationEmail({
            to,
            workspaceName: workspace.name,
            workspaceSlug: workspace.slug,
            inviterName: inviter?.name || "A teammate",
            inviterEmail: inviter?.email || req.user!.email,
            role: role === "ADMIN" ? "Admin" : role === "GUEST" ? "Guest" : "Member",
          })
        )
      );

      for (const result of results) {
        if (result.sent) {
          emailsSent += 1;
        } else {
          emailsFailed += 1;
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: `Successfully invited ${normalizedEmails.length} teammate${normalizedEmails.length > 1 ? "s" : ""}`,
      count: normalizedEmails.length,
      emailsSent,
      emailsFailed,
    });
  } catch (error) {
    console.error("Invite teammates error:", error);
    return res.status(500).json({
      error: "Internal server error while sending invitations",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/workspaces/members
 * Retrieves all members of the active workspace for issue assignment pickers.
 */
export const getWorkspaceMembers = async (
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
      return res.status(200).json({ success: true, members: [] });
    }

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatarUrl: users.avatarUrl,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, access.workspaceId));

    return res.status(200).json({
      success: true,
      members,
    });
  } catch (error) {
    console.error("Get workspace members error:", error);
    return res.status(500).json({
      error: "Internal server error while fetching workspace members",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/workspaces/members/:userId
 * Updates a workspace member's role (ADMIN only, protects last ADMIN).
 */
export const updateWorkspaceMemberRole = async (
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

    const targetUserId = String(req.params.userId);
    if (!uuidSchema.safeParse(targetUserId).success) {
      return res.status(400).json({
        error: "Invalid user ID",
        code: "INVALID_ID",
      });
    }

    const parseResult = updateWorkspaceMemberRoleSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { role, workspaceId: bodyWorkspaceId } = parseResult.data;
    const access = await resolveWorkspaceAccess(
      req.user.id,
      bodyWorkspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const [targetMembership] = await db
      .select({
        id: workspaceMembers.id,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, access.workspaceId),
          eq(workspaceMembers.userId, targetUserId)
        )
      )
      .limit(1);

    if (!targetMembership) {
      return res.status(404).json({
        error: "Workspace member not found",
        code: "MEMBER_NOT_FOUND",
      });
    }

    // Prevent demoting the last workspace ADMIN
    if (targetMembership.role === "ADMIN" && role !== "ADMIN") {
      const admins = await db
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, access.workspaceId),
            eq(workspaceMembers.role, "ADMIN")
          )
        );

      if (admins.length <= 1) {
        return res.status(400).json({
          error: "Workspace must retain at least one Admin",
          code: "CANNOT_DEMOTE_LAST_ADMIN",
        });
      }
    }

    const [updated] = await db
      .update(workspaceMembers)
      .set({ role })
      .where(eq(workspaceMembers.id, targetMembership.id))
      .returning();

    return res.status(200).json({
      success: true,
      message: "Workspace member role updated",
      member: updated,
    });
  } catch (error) {
    console.error("Update workspace member role error:", error);
    return res.status(500).json({
      error: "Internal server error while updating workspace member",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/workspaces/members/:userId
 * Removes a member from the workspace (ADMIN only, protects last ADMIN).
 */
export const removeWorkspaceMember = async (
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

    const targetUserId = String(req.params.userId);
    if (!uuidSchema.safeParse(targetUserId).success) {
      return res.status(400).json({
        error: "Invalid user ID",
        code: "INVALID_ID",
      });
    }

    const queryWorkspaceId =
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      queryWorkspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const [targetMembership] = await db
      .select({
        id: workspaceMembers.id,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, access.workspaceId),
          eq(workspaceMembers.userId, targetUserId)
        )
      )
      .limit(1);

    if (!targetMembership) {
      return res.status(404).json({
        error: "Workspace member not found",
        code: "MEMBER_NOT_FOUND",
      });
    }

    if (targetMembership.role === "ADMIN") {
      const admins = await db
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, access.workspaceId),
            eq(workspaceMembers.role, "ADMIN")
          )
        );

      if (admins.length <= 1) {
        return res.status(400).json({
          error: "Cannot remove the last Admin from the workspace",
          code: "CANNOT_REMOVE_LAST_ADMIN",
        });
      }
    }

    await db
      .delete(workspaceMembers)
      .where(eq(workspaceMembers.id, targetMembership.id));

    // Also remove from all teams inside this workspace
    const workspaceTeams = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.workspaceId, access.workspaceId));

    if (workspaceTeams.length > 0) {
      await db.delete(teamMembers).where(
        and(
          inArray(
            teamMembers.teamId,
            workspaceTeams.map((t) => t.id)
          ),
          eq(teamMembers.userId, targetUserId)
        )
      );
    }

    return res.status(200).json({
      success: true,
      message: "Member removed from workspace",
    });
  } catch (error) {
    console.error("Remove workspace member error:", error);
    return res.status(500).json({
      error: "Internal server error while removing workspace member",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/workspaces/settings
 * Returns persisted workspace defaults and feature flags for the active workspace.
 */
export const getWorkspaceSettings = async (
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

    const queryWorkspaceId =
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      queryWorkspaceId,
      res,
      { allowEmptyIfNoWorkspace: true }
    );
    if (!access) return;

    if (!access.workspaceId) {
      return res.status(200).json({
        success: true,
        settings: normalizeWorkspaceSettings(null),
      });
    }

    const [ws] = await db
      .select({ settings: workspaces.settings })
      .from(workspaces)
      .where(eq(workspaces.id, access.workspaceId))
      .limit(1);

    return res.status(200).json({
      success: true,
      settings: normalizeWorkspaceSettings(ws?.settings),
    });
  } catch (error) {
    console.error("Get workspace settings error:", error);
    return res.status(500).json({
      error: "Internal server error while loading workspace settings",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/workspaces/settings
 * Persists workspace-wide issue defaults, project defaults, and feature flags (ADMIN only).
 */
export const updateWorkspaceSettings = async (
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

    const parseResult = updateWorkspaceSettingsSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { workspaceId, issueDefaults, projectDefaults, features } =
      parseResult.data;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      workspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const [existing] = await db
      .select({ settings: workspaces.settings })
      .from(workspaces)
      .where(eq(workspaces.id, access.workspaceId))
      .limit(1);

    const current = normalizeWorkspaceSettings(existing?.settings);
    const merged = normalizeWorkspaceSettings({
      issueDefaults: {
        ...current.issueDefaults,
        ...(issueDefaults ?? {}),
      },
      projectDefaults: {
        ...current.projectDefaults,
        ...(projectDefaults ?? {}),
      },
      features: {
        ...current.features,
        ...(features ?? {}),
      },
    });

    await db
      .update(workspaces)
      .set({
        settings: merged,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, access.workspaceId));

    emitWorkspaceEvent(access.workspaceId, "workspace:settings_changed", {
      workspaceId: access.workspaceId,
      settings: merged,
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      settings: merged,
    });
  } catch (error) {
    console.error("Update workspace settings error:", error);
    return res.status(500).json({
      error: "Internal server error while saving workspace settings",
      code: "INTERNAL_ERROR",
    });
  }
};
