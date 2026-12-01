import { Server as HttpServer } from "node:http";
import { Request } from "express";
import { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { and, eq } from "drizzle-orm";
import { db } from "./db/db.js";
import { issues, users, workspaceMembers } from "./db/schema.js";
import { hasEnv, requireEnv } from "./utils/env.js";

export interface SocketViewer {
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

interface AuthenticatedSocketData {
  user: SocketViewer;
  workspaceIds: Set<string>;
}

let ioInstance: Server | null = null;

// Tracks active socketIds viewing each issueId: issueId -> Map<socketId, SocketViewer>
const issuePresenceMap = new Map<string, Map<string, SocketViewer>>();

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }

  return result;
}

function getDeduplicatedViewers(issueId: string): SocketViewer[] {
  const socketMap = issuePresenceMap.get(issueId);
  if (!socketMap) return [];

  const uniqueByUser = new Map<string, SocketViewer>();
  for (const viewer of socketMap.values()) {
    if (!uniqueByUser.has(viewer.userId)) {
      uniqueByUser.set(viewer.userId, viewer);
    }
  }
  return Array.from(uniqueByUser.values());
}

function broadcastIssuePresence(issueId: string): void {
  if (!ioInstance) return;
  ioInstance.to(`issue:${issueId}`).emit("issue:presence", {
    issueId,
    viewers: getDeduplicatedViewers(issueId),
  });
}

function removeSocketFromIssue(socketId: string, issueId: string): void {
  const socketMap = issuePresenceMap.get(issueId);
  if (!socketMap) return;

  if (socketMap.delete(socketId)) {
    if (socketMap.size === 0) {
      issuePresenceMap.delete(issueId);
    }
    broadcastIssuePresence(issueId);
  }
}

export function initSocketServer(httpServer: HttpServer): Server {
  const clientUrl = requireEnv("APP_URL").replace(/\/+$/, "");
  const allowedOrigins = Array.from(
    new Set([
      clientUrl,
      ...(clientUrl.includes("localhost")
        ? [clientUrl.replace("localhost", "127.0.0.1")]
        : []),
    ])
  );

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  // Authenticate every socket handshake via HttpOnly access_token cookie
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = cookies.access_token || cookies.token;
      if (!token) {
        return next(new Error("UNAUTHORIZED"));
      }

      if (!hasEnv("JWT_SECRET")) {
        return next(new Error("SERVER_MISCONFIGURED"));
      }
      const secret = requireEnv("JWT_SECRET");

      const decoded = jwt.verify(token, secret, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;

      const userId = (decoded.sub || decoded.id) as string | undefined;
      if (!userId) {
        return next(new Error("UNAUTHORIZED"));
      }

      const [userRow] = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!userRow) {
        return next(new Error("UNAUTHORIZED"));
      }

      const memberships = await db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, userRow.id));

      const data: AuthenticatedSocketData = {
        user: {
          userId: userRow.id,
          name: userRow.name,
          email: userRow.email,
          avatarUrl: userRow.avatarUrl,
        },
        workspaceIds: new Set(memberships.map((m) => m.workspaceId)),
      };

      socket.data = data;
      return next();
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        return next(new Error("TOKEN_EXPIRED"));
      }
      return next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const authData = socket.data as AuthenticatedSocketData;

    // Join personal user room for targeted notifications
    socket.join(`user:${authData.user.userId}`);

    // Join rooms for all workspaces the user belongs to
    for (const workspaceId of authData.workspaceIds) {
      socket.join(`workspace:${workspaceId}`);
    }

    // Track viewer presence on an issue (after verifying workspace access)
    socket.on("issue:join", async (issueId: unknown) => {
      if (typeof issueId !== "string" || !issueId) return;

      try {
        const [issueRow] = await db
          .select({ id: issues.id, workspaceId: issues.workspaceId })
          .from(issues)
          .where(eq(issues.id, issueId))
          .limit(1);

        if (!issueRow) return;

        // Re-verify membership if not already cached in socket.data
        if (!authData.workspaceIds.has(issueRow.workspaceId)) {
          const [member] = await db
            .select({ id: workspaceMembers.id })
            .from(workspaceMembers)
            .where(
              and(
                eq(workspaceMembers.workspaceId, issueRow.workspaceId),
                eq(workspaceMembers.userId, authData.user.userId)
              )
            )
            .limit(1);

          if (!member) return;
          authData.workspaceIds.add(issueRow.workspaceId);
          socket.join(`workspace:${issueRow.workspaceId}`);
        }

        await socket.join(`issue:${issueId}`);

        let socketMap = issuePresenceMap.get(issueId);
        if (!socketMap) {
          socketMap = new Map();
          issuePresenceMap.set(issueId, socketMap);
        }
        socketMap.set(socket.id, authData.user);
        broadcastIssuePresence(issueId);
      } catch (err) {
        console.error("Socket issue:join error:", err);
      }
    });

    socket.on("issue:leave", async (issueId: unknown) => {
      if (typeof issueId !== "string" || !issueId) return;
      await socket.leave(`issue:${issueId}`);
      removeSocketFromIssue(socket.id, issueId);
    });

    socket.on("disconnecting", () => {
      for (const room of socket.rooms) {
        if (room.startsWith("issue:")) {
          const issueId = room.slice("issue:".length);
          removeSocketFromIssue(socket.id, issueId);
        }
      }
    });
  });

  ioInstance = io;
  return io;
}

export function getIO(): Server | null {
  return ioInstance;
}

export function getSourceSocketId(req: Request): string | undefined {
  const header = req.headers["x-socket-id"];
  return typeof header === "string" && header.trim() ? header.trim() : undefined;
}

export function emitWorkspaceEvent(
  workspaceId: string,
  event: string,
  payload: unknown
): void {
  if (!ioInstance || !workspaceId) return;
  ioInstance.to(`workspace:${workspaceId}`).emit(event, payload);
}

export function emitUserEvent(
  userId: string,
  event: string,
  payload: unknown
): void {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
}
