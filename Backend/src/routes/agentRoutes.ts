import { Router } from "express";
import {
  deleteAgentChat,
  getAgentChat,
  getAgentStatus,
  reindexWorkspace,
  sendAgentMessage,
} from "../controllers/agentController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/status", requireAuth, getAgentStatus);
router.get("/chats/:chatId", requireAuth, getAgentChat);
router.post("/chat", requireAuth, sendAgentMessage);
router.post("/reindex", requireAuth, reindexWorkspace);
router.delete("/chats/:chatId", requireAuth, deleteAgentChat);

export default router;
