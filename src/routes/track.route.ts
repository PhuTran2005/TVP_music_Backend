import express from "express";
import {
  protect,
  authorize,
  optionalAuth,
} from "../middlewares/auth.middleware";
import { uploadTrackFiles } from "../config/multer"; // Middleware xử lý file
import * as trackController from "../controllers/track.controller";

const router = express.Router();

// --- PUBLIC ---
router.get("/", optionalAuth, trackController.getTracks);
router.get("/:id", optionalAuth, trackController.getTrackDetail);

// --- PROTECTED ---
router.use(protect);

// Create: Artist & Admin
router.post(
  "/upload",
  authorize("artist", "admin"),
  uploadTrackFiles, // Hỗ trợ 2 field: 'audio', 'coverImage'
  trackController.uploadTrack
);

// Update: Artist & Admin (Chủ sở hữu)
// Dùng uploadTrackFiles để cho phép update ảnh bìa (audio ko update đc)
router.patch(
  "/:id",
  authorize("artist", "admin"),
  uploadTrackFiles,
  trackController.updateTrack
);

// Delete: Artist & Admin
router.delete(
  "/:id",
  authorize("artist", "admin"),
  trackController.deleteTrack
);

export default router;
