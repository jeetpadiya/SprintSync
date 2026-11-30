import { Router, Request, Response } from "express";
import authRoutes from "./authRoutes.js";
import workspaceRoutes from "./workspaceRoutes.js";
import teamRoutes from "./teamRoutes.js";
import issueRoutes from "./issueRoutes.js";
import labelRoutes from "./labelRoutes.js";
import documentRoutes from "./documentRoutes.js";
import projectRoutes from "./projectRoutes.js";
import cycleRoutes from "./cycleRoutes.js";
import githubRoutes from "./githubRoutes.js";
import notificationRoutes from "./notificationRoutes.js";
import agentRoutes from "./agentRoutes.js";
import viewRoutes from "./viewRoutes.js";
import { db } from "../db/db.js";
import { users } from "../db/schema.js";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

// Health Check: GET /api/health
router.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({ status: "ok", message: "SprintSync API is running" });
});

// Auth Routes: /api/auth/*
router.use("/auth", authRoutes);

// Workspace Routes: /api/workspaces/*
router.use("/workspaces", workspaceRoutes);

// Teams Routes: /api/teams/*
router.use("/teams", teamRoutes);

// Issue Routes: /api/issues/*
router.use("/issues", issueRoutes);

// Label Routes: /api/labels/*
router.use("/labels", labelRoutes);

// Document Routes: /api/documents/*
router.use("/documents", documentRoutes);

// Project Routes: /api/projects/*
router.use("/projects", projectRoutes);

// Cycle Routes: /api/cycles/*
router.use("/cycles", cycleRoutes);

// GitHub Integration Routes: /api/integrations/github/*
router.use("/integrations/github", githubRoutes);

// Notification Routes: /api/notifications/*
router.use("/notifications", notificationRoutes);

// Agent Hybrid RAG Routes: /api/agent/*
router.use("/agent", agentRoutes);

// Persistent Saved Views Routes: /api/views/*
router.use("/views", viewRoutes);

// Users admin endpoint: GET /api/users (Protected, ADMIN only, no sensitive fields)
router.get(
  "/users",
  requireAuth,
  requireRole(["ADMIN"]),
  async (_req: Request, res: Response) => {
    try {
      const allUsers = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          title: users.title,
          avatarUrl: users.avatarUrl,
          createdAt: users.createdAt,
        })
        .from(users);
      res.status(200).json({ success: true, data: allUsers });
    } catch (error) {
      console.error("Database query failed:", error);
      res.status(500).json({
        success: false,
        message: "Database query failed",
      });
    }
  }
);

export default router;
