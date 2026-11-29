import { Router } from "express";
import {
  connectGithub,
  disconnectGithub,
  getGithubStatus,
  githubCallback,
  githubWebhook,
  syncGithubNow,
  updateGithubRepo,
} from "../controllers/githubController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

// Protected Workspace GitHub Integration Routes
router.get("/connect", requireAuth, connectGithub);
router.get("/status", requireAuth, getGithubStatus);
router.patch("/repos/:repoId", requireAuth, updateGithubRepo);
router.post("/sync", requireAuth, syncGithubNow);
router.delete("/", requireAuth, disconnectGithub);

// Public OAuth/Install Callback & HMAC-Verified Webhook
router.get("/callback", githubCallback);
router.post("/webhook", githubWebhook);

export default router;
