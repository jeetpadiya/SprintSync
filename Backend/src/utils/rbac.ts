import { Response } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import { teamMembers, workspaceMembers } from "../db/schema.js";

export type WorkspaceRole = "ADMIN" | "MEMBER" | "GUEST";
export type TeamRole = "LEAD" | "MEMBER";

export const uuidSchema = z.string().uuid();

export const WORKSPACE_WRITE_ROLES: WorkspaceRole[] = ["ADMIN", "MEMBER"];
export const WORKSPACE_ADMIN_ROLES: WorkspaceRole[] = ["ADMIN"];
export const WORKSPACE_ALL_ROLES: WorkspaceRole[] = ["ADMIN", "MEMBER", "GUEST"];

export interface ResolvedWorkspaceAccess {
  workspaceId: string | null;
  role: WorkspaceRole | null;
}

function normalizeWorkspaceRole(rawRole: string | undefined): WorkspaceRole {
  if (rawRole === "ADMIN" || rawRole === "GUEST") return rawRole;
  return "MEMBER";
}

/**
 * Checks that `userId` belongs to `workspaceId` and optionally holds one of `allowedRoles`.
 * Sends a 403 error response and returns null on failure.
 */
export async function assertWorkspaceRole(
  userId: string,
  workspaceId: string,
  res: Response,
  allowedRoles: WorkspaceRole[] = WORKSPACE_ALL_ROLES
): Promise<WorkspaceRole | null> {
  if (!uuidSchema.safeParse(workspaceId).success) {
    res.status(400).json({
      error: "Invalid workspace ID",
      code: "INVALID_WORKSPACE_ID",
    });
    return null;
  }

  const [membership] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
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

  const role = normalizeWorkspaceRole(membership.role);
  if (!allowedRoles.includes(role)) {
    res.status(403).json({
      error: "Insufficient workspace permissions for this action",
      code: "INSUFFICIENT_PERMISSIONS",
    });
    return null;
  }

  return role;
}

/**
 * Resolves the workspace ID (either requested or user's primary workspace) and verifies
 * membership + role authorization in a single fail-closed call.
 */
export async function resolveWorkspaceAccess(
  userId: string,
  requestedWorkspaceId: string | undefined,
  res: Response,
  options: {
    allowedRoles?: WorkspaceRole[];
    allowEmptyIfNoWorkspace?: boolean;
  } = {}
): Promise<ResolvedWorkspaceAccess | null> {
  const {
    allowedRoles = WORKSPACE_ALL_ROLES,
    allowEmptyIfNoWorkspace = false,
  } = options;

  if (requestedWorkspaceId) {
    const role = await assertWorkspaceRole(
      userId,
      requestedWorkspaceId,
      res,
      allowedRoles
    );
    if (!role) return null;
    return { workspaceId: requestedWorkspaceId, role };
  }

  const [membership] = await db
    .select({
      workspaceId: workspaceMembers.workspaceId,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId))
    .limit(1);

  if (!membership) {
    if (allowEmptyIfNoWorkspace) {
      return { workspaceId: null, role: null };
    }
    res.status(400).json({
      error: "No workspace found for this user",
      code: "NO_WORKSPACE",
    });
    return null;
  }

  const role = normalizeWorkspaceRole(membership.role);
  if (!allowedRoles.includes(role)) {
    res.status(403).json({
      error: "Insufficient workspace permissions for this action",
      code: "INSUFFICIENT_PERMISSIONS",
    });
    return null;
  }

  return { workspaceId: membership.workspaceId, role };
}

/**
 * Verifies the user is either a workspace ADMIN or a LEAD on the target team.
 */
export async function assertCanManageTeamMembers(
  userId: string,
  teamId: string,
  workspaceRole: WorkspaceRole,
  res: Response
): Promise<boolean> {
  if (workspaceRole === "ADMIN") {
    return true;
  }

  if (workspaceRole === "GUEST") {
    res.status(403).json({
      error: "Guests cannot manage team members",
      code: "INSUFFICIENT_PERMISSIONS",
    });
    return false;
  }

  const [teamMembership] = await db
    .select({ role: teamMembers.role })
    .from(teamMembers)
    .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
    .limit(1);

  if (teamMembership?.role === "LEAD") {
    return true;
  }

  res.status(403).json({
    error: "Only workspace admins or team leads can manage team members",
    code: "INSUFFICIENT_PERMISSIONS",
  });
  return false;
}
