import { Request, Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/db.js";
import {
  githubConnections,
  githubRepositories,
  issuePullRequests,
  issues,
  workspaceMembers,
} from "../db/schema.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import {
  WORKSPACE_ADMIN_ROLES,
  WORKSPACE_WRITE_ROLES,
  resolveWorkspaceAccess,
  uuidSchema,
} from "../utils/rbac.js";
import { emitWorkspaceEvent, getSourceSocketId } from "../socket.js";
import {
  GithubPullRequestPayload,
  exchangeGithubOAuthCode,
  getGithubAppConfig,
  getInstallationDetails,
  processPullRequestForWorkspace,
  signGithubState,
  syncInstallationRepositories,
  syncWorkspacePullRequests,
  userHasInstallationAccess,
  verifyGithubState,
  verifyGithubWebhookSignature,
} from "../services/githubService.js";

const updateGithubRepoSchema = z.object({
  syncEnabled: z.boolean().optional(),
  teamId: z.string().uuid().nullable().optional(),
});

function sanitizeReturnTo(raw: unknown): string {
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  return "/settings?tab=integrations";
}

function appendQueryFlag(path: string, key: string, value: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

/**
 * GET /api/integrations/github/connect
 * Generates a signed GitHub App installation URL (ADMIN only).
 */
export const connectGithub = async (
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

    const config = getGithubAppConfig();
    if (!config.configured) {
      return res.status(503).json({
        error:
          "GitHub App credentials are not configured yet in Backend/.env (GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GITHUB_PRIVATE_KEY).",
        code: "GITHUB_NOT_CONFIGURED",
      });
    }

    const requestedWorkspaceId =
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      requestedWorkspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const returnTo = sanitizeReturnTo(req.query.returnTo);
    const state = signGithubState({
      workspaceId: access.workspaceId,
      userId: req.user.id,
      returnTo,
    });

    const installUrl = `https://github.com/apps/${encodeURIComponent(
      config.appSlug
    )}/installations/new?state=${encodeURIComponent(state)}`;

    return res.status(200).json({
      success: true,
      installUrl,
    });
  } catch (error) {
    console.error("GitHub connect error:", error);
    return res.status(500).json({
      error: "Failed to initiate GitHub App connection",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/integrations/github/callback
 * Handles the GitHub App installation + OAuth callback redirect.
 */
export const githubCallback = async (
  req: Request,
  res: Response
): Promise<void> => {
  const config = getGithubAppConfig();
  const rawState = typeof req.query.state === "string" ? req.query.state : "";
  const parsedState = verifyGithubState(rawState);

  if (!parsedState) {
    res.redirect(
      `${config.appUrl}/settings?tab=integrations&github=error&reason=invalid_state`
    );
    return;
  }

  const installationId =
    typeof req.query.installation_id === "string"
      ? req.query.installation_id.trim()
      : "";
  const code = typeof req.query.code === "string" ? req.query.code.trim() : "";
  const setupAction =
    typeof req.query.setup_action === "string" ? req.query.setup_action : "";

  if (!installationId || !/^\d+$/.test(installationId)) {
    res.redirect(
      `${config.appUrl}${appendQueryFlag(
        parsedState.returnTo,
        "github",
        "cancelled"
      )}`
    );
    return;
  }

  try {
    // Re-verify caller still holds ADMIN role in the target workspace
    const [adminMembership] = await db
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, parsedState.workspaceId),
          eq(workspaceMembers.userId, parsedState.userId)
        )
      )
      .limit(1);

    if (!adminMembership || adminMembership.role !== "ADMIN") {
      res.redirect(
        `${config.appUrl}${appendQueryFlag(
          parsedState.returnTo,
          "github",
          "forbidden"
        )}`
      );
      return;
    }

    if (code) {
      const userAccessToken = await exchangeGithubOAuthCode(code, config);
      const hasAccess = await userHasInstallationAccess(
        userAccessToken,
        installationId
      );
      if (!hasAccess) {
        res.redirect(
          `${config.appUrl}${appendQueryFlag(
            parsedState.returnTo,
            "github",
            "forbidden"
          )}`
        );
        return;
      }
    } else if (setupAction === "update") {
      const [existingConn] = await db
        .select({ installationId: githubConnections.installationId })
        .from(githubConnections)
        .where(eq(githubConnections.workspaceId, parsedState.workspaceId))
        .limit(1);

      if (!existingConn || existingConn.installationId !== installationId) {
        res.redirect(
          `${config.appUrl}${appendQueryFlag(
            parsedState.returnTo,
            "github",
            "error"
          )}`
        );
        return;
      }
    } else {
      res.redirect(
        `${config.appUrl}${appendQueryFlag(
          parsedState.returnTo,
          "github",
          "error"
        )}`
      );
      return;
    }

    const details = await getInstallationDetails(installationId, config);

    const [connection] = await db
      .insert(githubConnections)
      .values({
        workspaceId: parsedState.workspaceId,
        installationId,
        accountLogin: details.accountLogin,
        accountType: details.accountType,
        connectedBy: parsedState.userId,
      })
      .onConflictDoUpdate({
        target: [githubConnections.workspaceId],
        set: {
          installationId,
          accountLogin: details.accountLogin,
          accountType: details.accountType,
          connectedBy: parsedState.userId,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (connection) {
      await syncInstallationRepositories(
        parsedState.workspaceId,
        connection.id,
        installationId
      );

      // Best-effort initial PR sync
      await syncWorkspacePullRequests(parsedState.workspaceId, {
        actorId: parsedState.userId,
      }).catch((err) => {
        console.warn("Initial PR sync warning:", err);
      });

      emitWorkspaceEvent(parsedState.workspaceId, "github:changed", {
        workspaceId: parsedState.workspaceId,
      });
    }

    res.redirect(
      `${config.appUrl}${appendQueryFlag(
        parsedState.returnTo,
        "github",
        "connected"
      )}`
    );
  } catch (error) {
    console.error("GitHub callback error:", error);
    res.redirect(
      `${config.appUrl}${appendQueryFlag(
        parsedState.returnTo,
        "github",
        "error"
      )}`
    );
  }
};

/**
 * GET /api/integrations/github/status
 * Returns GitHub connection, synced repos, and linked pull requests for active workspace.
 */
export const getGithubStatus = async (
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

    const config = getGithubAppConfig();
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
        configured: config.configured,
        appSlug: config.appSlug || null,
        connection: null,
        repositories: [],
        pullRequests: [],
      });
    }

    const [connection] = await db
      .select()
      .from(githubConnections)
      .where(eq(githubConnections.workspaceId, access.workspaceId))
      .limit(1);

    if (!connection) {
      return res.status(200).json({
        success: true,
        configured: config.configured,
        appSlug: config.appSlug || null,
        connection: null,
        repositories: [],
        pullRequests: [],
      });
    }

    const [repositories, pullRequests] = await Promise.all([
      db
        .select()
        .from(githubRepositories)
        .where(eq(githubRepositories.workspaceId, access.workspaceId))
        .orderBy(githubRepositories.fullName),
      db
        .select({
          id: issuePullRequests.id,
          issueId: issuePullRequests.issueId,
          repoFullName: issuePullRequests.repoFullName,
          prNumber: issuePullRequests.prNumber,
          title: issuePullRequests.title,
          url: issuePullRequests.url,
          branchName: issuePullRequests.branchName,
          state: issuePullRequests.state,
          authorLogin: issuePullRequests.authorLogin,
          authorAvatarUrl: issuePullRequests.authorAvatarUrl,
          updatedAt: issuePullRequests.updatedAt,
          issueIdentifier: issues.identifier,
          issueTitle: issues.title,
          issueStatus: issues.status,
        })
        .from(issuePullRequests)
        .innerJoin(issues, eq(issues.id, issuePullRequests.issueId))
        .where(eq(issuePullRequests.workspaceId, access.workspaceId))
        .orderBy(desc(issuePullRequests.updatedAt)),
    ]);

    return res.status(200).json({
      success: true,
      configured: config.configured,
      appSlug: config.appSlug || null,
      connection,
      repositories,
      pullRequests,
    });
  } catch (error) {
    console.error("Get GitHub status error:", error);
    return res.status(500).json({
      error: "Failed to fetch GitHub integration status",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/integrations/github/repos/:repoId
 * Enables/disables syncing or assigns a default team for a connected repo (ADMIN only).
 */
export const updateGithubRepo = async (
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

    const repoId = String(req.params.repoId);
    if (!uuidSchema.safeParse(repoId).success) {
      return res.status(400).json({ error: "Invalid repo ID", code: "INVALID_ID" });
    }

    const parseResult = updateGithubRepoSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const [repo] = await db
      .select()
      .from(githubRepositories)
      .where(eq(githubRepositories.id, repoId))
      .limit(1);

    if (!repo) {
      return res.status(404).json({
        error: "Repository not found",
        code: "REPO_NOT_FOUND",
      });
    }

    const access = await resolveWorkspaceAccess(
      req.user.id,
      repo.workspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access) return;

    const updateFields: Record<string, unknown> = { updatedAt: new Date() };
    if (parseResult.data.syncEnabled !== undefined) {
      updateFields.syncEnabled = parseResult.data.syncEnabled;
    }
    if (parseResult.data.teamId !== undefined) {
      updateFields.teamId = parseResult.data.teamId;
    }

    const [updated] = await db
      .update(githubRepositories)
      .set(updateFields)
      .where(eq(githubRepositories.id, repoId))
      .returning();

    emitWorkspaceEvent(repo.workspaceId, "github:changed", {
      workspaceId: repo.workspaceId,
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      repository: updated,
    });
  } catch (error) {
    console.error("Update GitHub repo error:", error);
    return res.status(500).json({
      error: "Failed to update repository configuration",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/integrations/github/sync
 * Manually refreshes repositories & links recent PRs for the active workspace.
 */
export const syncGithubNow = async (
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

    const config = getGithubAppConfig();
    if (!config.configured) {
      return res.status(503).json({
        error: "GitHub App credentials are not configured",
        code: "GITHUB_NOT_CONFIGURED",
      });
    }

    const requestedWorkspaceId =
      typeof req.body?.workspaceId === "string"
        ? req.body.workspaceId
        : undefined;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      requestedWorkspaceId,
      res,
      { allowedRoles: WORKSPACE_WRITE_ROLES }
    );
    if (!access || !access.workspaceId) return;

    const [connection] = await db
      .select()
      .from(githubConnections)
      .where(eq(githubConnections.workspaceId, access.workspaceId))
      .limit(1);

    if (!connection) {
      return res.status(404).json({
        error: "GitHub is not connected to this workspace",
        code: "GITHUB_NOT_CONNECTED",
      });
    }

    await syncInstallationRepositories(
      access.workspaceId,
      connection.id,
      connection.installationId
    );

    const summary = await syncWorkspacePullRequests(access.workspaceId, {
      actorId: req.user.id,
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      ...summary,
    });
  } catch (error) {
    console.error("GitHub sync error:", error);
    return res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "Failed to sync GitHub repositories & PRs",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * DELETE /api/integrations/github
 * Disconnects GitHub from the workspace (ADMIN only).
 */
export const disconnectGithub = async (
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

    const requestedWorkspaceId =
      typeof req.query.workspaceId === "string"
        ? req.query.workspaceId
        : undefined;

    const access = await resolveWorkspaceAccess(
      req.user.id,
      requestedWorkspaceId,
      res,
      { allowedRoles: WORKSPACE_ADMIN_ROLES }
    );
    if (!access || !access.workspaceId) return;

    await db
      .delete(githubConnections)
      .where(eq(githubConnections.workspaceId, access.workspaceId));

    emitWorkspaceEvent(access.workspaceId, "github:changed", {
      workspaceId: access.workspaceId,
      sourceSocketId: getSourceSocketId(req),
    });

    return res.status(200).json({
      success: true,
      message: "GitHub disconnected",
    });
  } catch (error) {
    console.error("GitHub disconnect error:", error);
    return res.status(500).json({
      error: "Failed to disconnect GitHub",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/integrations/github/webhook
 * Public webhook endpoint verified via HMAC X-Hub-Signature-256.
 */
export const githubWebhook = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  try {
    const config = getGithubAppConfig();
    if (!config.webhookSecret) {
      return res.status(503).json({
        error: "Webhook secret is not configured",
        code: "WEBHOOK_NOT_CONFIGURED",
      });
    }

    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.headers["x-hub-signature-256"] as string | undefined;

    if (!verifyGithubWebhookSignature(rawBody, signature, config.webhookSecret)) {
      return res.status(401).json({
        error: "Invalid GitHub webhook signature",
        code: "INVALID_SIGNATURE",
      });
    }

    const event = req.headers["x-github-event"] as string | undefined;
    const payload = req.body as Record<string, any>;

    if (event === "ping") {
      return res.status(200).json({ ok: true, pong: true });
    }

    const installationId = payload?.installation?.id
      ? String(payload.installation.id)
      : null;

    if (!installationId) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const connections = await db
      .select()
      .from(githubConnections)
      .where(eq(githubConnections.installationId, installationId));

    if (connections.length === 0) {
      return res.status(200).json({ ok: true, unmatched: true });
    }

    if (event === "installation" && payload?.action === "deleted") {
      await db
        .delete(githubConnections)
        .where(eq(githubConnections.installationId, installationId));

      for (const conn of connections) {
        emitWorkspaceEvent(conn.workspaceId, "github:changed", {
          workspaceId: conn.workspaceId,
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (event === "installation_repositories") {
      for (const conn of connections) {
        if (Array.isArray(payload.repositories_removed)) {
          for (const removed of payload.repositories_removed) {
            await db
              .delete(githubRepositories)
              .where(
                and(
                  eq(githubRepositories.workspaceId, conn.workspaceId),
                  eq(githubRepositories.githubRepoId, String(removed.id))
                )
              );
          }
        }

        await syncInstallationRepositories(
          conn.workspaceId,
          conn.id,
          installationId
        );
        emitWorkspaceEvent(conn.workspaceId, "github:changed", {
          workspaceId: conn.workspaceId,
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (
      (event === "pull_request" || event === "pull_request_review") &&
      payload?.pull_request &&
      payload?.repository?.full_name
    ) {
      const pr = payload.pull_request as GithubPullRequestPayload;
      const repoFullName = String(payload.repository.full_name);

      for (const conn of connections) {
        await processPullRequestForWorkspace(conn.workspaceId, repoFullName, pr);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("GitHub webhook error:", error);
    return res.status(500).json({
      error: "Internal error processing webhook",
      code: "INTERNAL_ERROR",
    });
  }
};
