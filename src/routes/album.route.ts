import express from "express";
import { protect, authorize } from "../middlewares/auth.middleware";
import { uploadImage } from "../config/multer";
import * as albumController from "../controllers/album.controller";

const router = express.Router();

// --- PUBLIC ---
router.get("/", albumController.getAlbums);
router.get("/:id", albumController.getAlbumDetail);

// --- PROTECTED ---
router.use(protect);

// Create
router.post(
  "/",
  authorize("artist", "admin"),
  uploadImage.single("coverImage"),
  albumController.createAlbum
);

// Update
router.patch(
  "/:id",
  authorize("artist", "admin"),
  uploadImage.single("coverImage"),
  albumController.updateAlbum
);

// Delete
router.delete(
  "/:id",
  authorize("artist", "admin"),
  albumController.deleteAlbum
);

export default router;
