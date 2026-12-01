import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/db.js";
import {
  githubConnections,
  githubRepositories,
  issuePullRequests,
  issues,
} from "../db/schema.js";
import { recordIssueActivities } from "../controllers/commentController.js";
import { emitWorkspaceEvent } from "../socket.js";
import { createNotifications } from "./notificationService.js";
import { hasEnv, requireEnv } from "../utils/env.js";

export interface GithubAppConfig {
  configured: boolean;
  appId: string;
  appSlug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
  appUrl: string;
}

export function getGithubAppConfig(): GithubAppConfig {
  const configured =
    hasEnv("GITHUB_APP_ID") &&
    hasEnv("GITHUB_APP_SLUG") &&
    hasEnv("GITHUB_CLIENT_ID") &&
    hasEnv("GITHUB_CLIENT_SECRET") &&
    hasEnv("GITHUB_PRIVATE_KEY");

  const appUrl = requireEnv("APP_URL").replace(/\/+$/, "");

  if (!configured) {
    return {
      configured: false,
      appId: "",
      appSlug: "",
      clientId: "",
      clientSecret: "",
      privateKey: "",
      webhookSecret: "",
      appUrl,
    };
  }

  const appId = requireEnv("GITHUB_APP_ID");
  const appSlug = requireEnv("GITHUB_APP_SLUG");
  const clientId = requireEnv("GITHUB_CLIENT_ID");
  const clientSecret = requireEnv("GITHUB_CLIENT_SECRET");
  const rawPrivateKey = requireEnv("GITHUB_PRIVATE_KEY");
  const privateKey = rawPrivateKey.includes("\\n")
    ? rawPrivateKey.replace(/\\n/g, "\n").trim()
    : rawPrivateKey;
  const webhookSecret = hasEnv("GITHUB_WEBHOOK_SECRET")
    ? requireEnv("GITHUB_WEBHOOK_SECRET")
    : "";

  return {
    configured: true,
    appId,
    appSlug,
    clientId,
    clientSecret,
    privateKey,
    webhookSecret,
    appUrl,
  };
}

function getStateSecret(): string {
  return requireEnv("JWT_SECRET");
}

export interface GithubOAuthState {
  workspaceId: string;
  userId: string;
  returnTo: string;
}

export function signGithubState(payload: GithubOAuthState): string {
  return jwt.sign(payload, getStateSecret(), {
    algorithm: "HS256",
    expiresIn: "15m",
  });
}

export function verifyGithubState(token: string): GithubOAuthState | null {
  try {
    const decoded = jwt.verify(token, getStateSecret(), {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;

    if (
      typeof decoded.workspaceId !== "string" ||
      typeof decoded.userId !== "string"
    ) {
      return null;
    }

    const returnTo =
      typeof decoded.returnTo === "string" &&
      decoded.returnTo.startsWith("/") &&
      !decoded.returnTo.startsWith("//")
        ? decoded.returnTo
        : "/settings?tab=integrations";

    return {
      workspaceId: decoded.workspaceId,
      userId: decoded.userId,
      returnTo,
    };
  } catch {
    return null;
  }
}

export function createGithubAppJwt(config: GithubAppConfig): string {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      iat: now - 60,
      exp: now + 9 * 60,
      iss: config.appId,
    },
    config.privateKey,
    { algorithm: "RS256" }
  );
}

async function githubFetch<T>(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "SprintSync-App",
      "X-GitHub-Api-Version": "2022-11-28",
      ...init.headers,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub API ${res.status}: ${text || res.statusText}`);
  }

  return (await res.json()) as T;
}

export async function getInstallationAccessToken(
  installationId: string,
  config = getGithubAppConfig()
): Promise<string> {
  const appJwt = createGithubAppJwt(config);
  const data = await githubFetch<{ token: string }>(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    appJwt,
    { method: "POST" }
  );
  return data.token;
}

export async function getInstallationDetails(
  installationId: string,
  config = getGithubAppConfig()
): Promise<{ accountLogin: string; accountType: string }> {
  const appJwt = createGithubAppJwt(config);
  const data = await githubFetch<{
    account?: { login?: string; type?: string };
  }>(`https://api.github.com/app/installations/${installationId}`, appJwt);

  return {
    accountLogin: data.account?.login || "github-account",
    accountType: data.account?.type || "User",
  };
}

export async function exchangeGithubOAuthCode(
  code: string,
  config = getGithubAppConfig()
): Promise<string> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
    }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || "Failed to exchange GitHub code"
    );
  }

  return data.access_token;
}

export async function userHasInstallationAccess(
  userAccessToken: string,
  installationId: string
): Promise<boolean> {
  const data = await githubFetch<{
    installations?: { id: number }[];
  }>("https://api.github.com/user/installations?per_page=100", userAccessToken);

  return Boolean(
    data.installations?.some((inst) => String(inst.id) === String(installationId))
  );
}

export interface GithubRepoItem {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
}

export async function syncInstallationRepositories(
  workspaceId: string,
  connectionId: string,
  installationId: string
): Promise<void> {
  const token = await getInstallationAccessToken(installationId);
  const data = await githubFetch<{ repositories?: GithubRepoItem[] }>(
    "https://api.github.com/installation/repositories?per_page=100",
    token
  );

  const repos = data.repositories ?? [];
  for (const repo of repos) {
    await db
      .insert(githubRepositories)
      .values({
        workspaceId,
        connectionId,
        githubRepoId: String(repo.id),
        fullName: repo.full_name,
        name: repo.name,
        isPrivate: Boolean(repo.private),
        defaultBranch: repo.default_branch || "main",
        syncEnabled: true,
      })
      .onConflictDoUpdate({
        target: [githubRepositories.workspaceId, githubRepositories.githubRepoId],
        set: {
          connectionId,
          fullName: repo.full_name,
          name: repo.name,
          isPrivate: Boolean(repo.private),
          defaultBranch: repo.default_branch || "main",
          updatedAt: new Date(),
        },
      });
  }
}

export interface GithubPullRequestPayload {
  number: number;
  title: string;
  html_url: string;
  body?: string | null;
  state: "open" | "closed";
  draft?: boolean;
  merged?: boolean;
  merged_at?: string | null;
  head?: { ref?: string | null };
  user?: { login?: string | null; avatar_url?: string | null };
}

export function extractIssueIdentifiers(
  texts: (string | null | undefined)[]
): string[] {
  const matches = new Set<string>();
  const regex = /\b([A-Za-z][A-Za-z0-9]{1,9}-\d+)\b/g;

  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(regex)) {
      if (match[1]) {
        matches.add(match[1].toUpperCase());
      }
    }
  }

  return Array.from(matches);
}

export function normalizePullRequestState(
  pr: GithubPullRequestPayload
): "OPEN" | "DRAFT" | "MERGED" | "CLOSED" {
  if (pr.merged || pr.merged_at) return "MERGED";
  if (pr.state === "closed") return "CLOSED";
  if (pr.draft) return "DRAFT";
  return "OPEN";
}

/**
 * Links a GitHub PR to any referenced SprintSync issues in a workspace,
 * automates issue status transitions, and emits Socket.io updates.
 */
export async function processPullRequestForWorkspace(
  workspaceId: string,
  repoFullName: string,
  pr: GithubPullRequestPayload,
  options: { actorId?: string | null; sourceSocketId?: string } = {}
): Promise<number> {
  const identifiers = extractIssueIdentifiers([
    pr.title,
    pr.head?.ref,
    pr.body,
  ]);
  if (identifiers.length === 0) return 0;

  const matchedIssues = await db
    .select({
      id: issues.id,
      identifier: issues.identifier,
      title: issues.title,
      status: issues.status,
      teamId: issues.teamId,
      assigneeId: issues.assigneeId,
      creatorId: issues.creatorId,
    })
    .from(issues)
    .where(
      and(
        eq(issues.workspaceId, workspaceId),
        inArray(issues.identifier, identifiers)
      )
    );

  if (matchedIssues.length === 0) return 0;

  const normalizedState = normalizePullRequestState(pr);
  let linkedCount = 0;

  for (const issueRow of matchedIssues) {
    const [existingLink] = await db
      .select({ id: issuePullRequests.id, state: issuePullRequests.state })
      .from(issuePullRequests)
      .where(
        and(
          eq(issuePullRequests.issueId, issueRow.id),
          eq(issuePullRequests.repoFullName, repoFullName),
          eq(issuePullRequests.prNumber, pr.number)
        )
      )
      .limit(1);

    await db
      .insert(issuePullRequests)
      .values({
        workspaceId,
        issueId: issueRow.id,
        repoFullName,
        prNumber: pr.number,
        title: pr.title.slice(0, 500),
        url: pr.html_url,
        branchName: pr.head?.ref ?? null,
        state: normalizedState,
        authorLogin: pr.user?.login ?? null,
        authorAvatarUrl: pr.user?.avatar_url ?? null,
      })
      .onConflictDoUpdate({
        target: [
          issuePullRequests.issueId,
          issuePullRequests.repoFullName,
          issuePullRequests.prNumber,
        ],
        set: {
          title: pr.title.slice(0, 500),
          url: pr.html_url,
          branchName: pr.head?.ref ?? null,
          state: normalizedState,
          authorLogin: pr.user?.login ?? null,
          authorAvatarUrl: pr.user?.avatar_url ?? null,
          updatedAt: new Date(),
        },
      });

    linkedCount += 1;

    // Auto-transition issue status from PR activity
    let nextStatus: string | null = null;
    if (
      normalizedState === "MERGED" &&
      issueRow.status !== "DONE" &&
      issueRow.status !== "CANCELED"
    ) {
      nextStatus = "DONE";
    } else if (
      normalizedState === "OPEN" &&
      (issueRow.status === "BACKLOG" ||
        issueRow.status === "TODO" ||
        issueRow.status === "IN_PROGRESS")
    ) {
      nextStatus = "IN_REVIEW";
    } else if (
      normalizedState === "DRAFT" &&
      (issueRow.status === "BACKLOG" || issueRow.status === "TODO")
    ) {
      nextStatus = "IN_PROGRESS";
    }

    if (nextStatus && nextStatus !== issueRow.status) {
      await db
        .update(issues)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(issues.id, issueRow.id));

      await recordIssueActivities([
        {
          issueId: issueRow.id,
          actorId: options.actorId ?? null,
          type: "STATUS_CHANGED",
          metadata: {
            from: issueRow.status,
            to: nextStatus,
            via: "GITHUB_PR",
            prNumber: pr.number,
            repoFullName,
          },
        },
      ]);
    } else if (!existingLink || existingLink.state !== normalizedState) {
      await recordIssueActivities([
        {
          issueId: issueRow.id,
          actorId: options.actorId ?? null,
          type: normalizedState === "MERGED" ? "PR_MERGED" : "PR_LINKED",
          metadata: {
            prNumber: pr.number,
            repoFullName,
            state: normalizedState,
          },
        },
      ]);
    }

    if (!existingLink || existingLink.state !== normalizedState) {
      const recipients = Array.from(
        new Set([issueRow.assigneeId, issueRow.creatorId].filter(Boolean))
      ) as string[];
      if (recipients.length > 0) {
        await createNotifications(
          recipients.map((recipientId) => ({
            workspaceId,
            recipientId,
            actorId: options.actorId ?? null,
            issueId: issueRow.id,
            type: normalizedState === "MERGED" ? "PR_MERGED" : "PR_LINKED",
            title: `${issueRow.identifier} · ${issueRow.title}`,
            body:
              normalizedState === "MERGED"
                ? `Pull request #${pr.number} was merged in ${repoFullName}`
                : `Pull request #${pr.number} (${normalizedState}) linked from ${repoFullName}`,
            metadata: {
              issueIdentifier: issueRow.identifier,
              prNumber: pr.number,
              repoFullName,
            },
          }))
        );
      }
    }

    emitWorkspaceEvent(workspaceId, "issue:updated", {
      workspaceId,
      teamId: issueRow.teamId,
      issueId: issueRow.id,
      sourceSocketId: options.sourceSocketId,
    });
  }

  emitWorkspaceEvent(workspaceId, "github:changed", {
    workspaceId,
    sourceSocketId: options.sourceSocketId,
  });

  return linkedCount;
}

export async function syncWorkspacePullRequests(
  workspaceId: string,
  options: { actorId?: string | null; sourceSocketId?: string } = {}
): Promise<{ syncedRepos: number; linkedPrs: number }> {
  const [connection] = await db
    .select()
    .from(githubConnections)
    .where(eq(githubConnections.workspaceId, workspaceId))
    .limit(1);

  if (!connection) {
    throw new Error("GitHub is not connected for this workspace");
  }

  const repos = await db
    .select()
    .from(githubRepositories)
    .where(
      and(
        eq(githubRepositories.workspaceId, workspaceId),
        eq(githubRepositories.syncEnabled, true)
      )
    );

  const token = await getInstallationAccessToken(connection.installationId);
  let linkedPrs = 0;

  for (const repo of repos) {
    const pulls = await githubFetch<GithubPullRequestPayload[]>(
      `https://api.github.com/repos/${repo.fullName}/pulls?state=all&sort=updated&direction=desc&per_page=30`,
      token
    );

    for (const pr of pulls) {
      linkedPrs += await processPullRequestForWorkspace(
        workspaceId,
        repo.fullName,
        pr,
        options
      );
    }
  }

  return { syncedRepos: repos.length, linkedPrs };
}

export function verifyGithubWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!rawBody || !signatureHeader || !secret) return false;

  const expected = `sha256=${crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex")}`;

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(signatureHeader, "utf8");

  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
