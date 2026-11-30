import { Router } from "express";
import {
  createView,
  deleteView,
  getViews,
  updateView,
} from "../controllers/viewController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", requireAuth, getViews);
router.post("/", requireAuth, createView);
router.patch("/:id", requireAuth, updateView);
router.delete("/:id", requireAuth, deleteView);

export default router;
