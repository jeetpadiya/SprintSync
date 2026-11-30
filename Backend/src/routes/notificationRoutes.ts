import { Router } from "express";
import {
  archiveAllNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  updateNotification,
} from "../controllers/notificationController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", requireAuth, getNotifications);
router.patch("/read-all", requireAuth, markAllNotificationsRead);
router.patch("/archive-all", requireAuth, archiveAllNotifications);
router.patch("/:id", requireAuth, updateNotification);
router.delete("/:id", requireAuth, deleteNotification);

export default router;
