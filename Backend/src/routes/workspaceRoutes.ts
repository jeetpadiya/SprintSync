import { Router } from "express";
import {
  createWorkspace,
  getUserWorkspaces,
  getWorkspaceMembers,
  inviteTeammates,
  updateWorkspaceMemberRole,
  removeWorkspaceMember,
} from "../controllers/workspaceController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

// GET /api/workspaces (Protected)
router.get("/", requireAuth, getUserWorkspaces);

// GET /api/workspaces/members (Protected)
router.get("/members", requireAuth, getWorkspaceMembers);

// PATCH /api/workspaces/members/:userId (Admin only)
router.patch("/members/:userId", requireAuth, updateWorkspaceMemberRole);

// DELETE /api/workspaces/members/:userId (Admin only)
router.delete("/members/:userId", requireAuth, removeWorkspaceMember);

// POST /api/workspaces (Protected)
router.post("/", requireAuth, createWorkspace);

// POST /api/workspaces/invite (Admin only)
router.post("/invite", requireAuth, inviteTeammates);

export default router;
