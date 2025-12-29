import express from "express";
import {
  protect,
  authorize,
  optionalAuth,
} from "../middlewares/auth.middleware";
import validate from "../middlewares/validate";

// 🔥 FIX: Import từ file cấu hình mới (config/upload.ts)
// File này chứa cấu hình upload lên B2 cho Audio/Cover
import { uploadTrackFiles } from "../config/upload";

import * as trackController from "../controllers/track.controller";

// Import Schemas
import {
  createTrackSchema,
  updateTrackSchema,
  getTracksSchema,
} from "../validations/track.validation";

const router = express.Router();

// ==========================================
// 🟢 PUBLIC ROUTES
// ==========================================

// Lấy danh sách (Có validate query)
router.get(
  "/",
  optionalAuth, // Để check bài Private của chính mình hoặc check isLiked
  validate(getTracksSchema),
  trackController.getTracks
);

// Xem chi tiết
router.get("/:id", optionalAuth, trackController.getTrackDetail);

// ==========================================
// 🟠 PROTECTED ROUTES (Artist & Admin)
// ==========================================
router.use(protect);

// 1. UPLOAD
// Thứ tự: Check quyền -> Upload Multer (B2) -> Validate Body (Zod) -> Controller
router.post(
  "/", // Chuẩn RESTful thì là POST / (tương ứng với /api/tracks)
  authorize("artist", "admin"),
  uploadTrackFiles,
  validate(createTrackSchema),
  trackController.uploadTrack
);

// 2. UPDATE
router.patch(
  "/:id",
  authorize("artist", "admin"),
  uploadTrackFiles,
  validate(updateTrackSchema),
  trackController.updateTrack
);

// 3. DELETE
router.delete(
  "/:id",
  authorize("artist", "admin"),
  trackController.deleteTrack
);

export default router;
