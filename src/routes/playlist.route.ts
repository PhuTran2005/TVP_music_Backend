import express from "express";
import { protect, optionalAuth } from "../middlewares/auth.middleware";
import { uploadImage } from "../config/multer";
import * as playlistController from "../controllers/playlist.controller";

const router = express.Router();

// --- PUBLIC (Có optional auth để check private playlist) ---
router.get("/:id", optionalAuth, playlistController.getPlaylistDetail);

// --- PROTECTED ---
router.use(protect);

// Create Playlist (Kèm ảnh bìa)
router.post(
  "/",
  uploadImage.single("coverImage"),
  playlistController.createPlaylist
);

// Get Mine
router.get("/me/all", playlistController.getMyPlaylists);

// Update Playlist
router.patch(
  "/:id",
  uploadImage.single("coverImage"),
  playlistController.updatePlaylist
);

// Delete Playlist
router.delete("/:id", playlistController.deletePlaylist);

// Manage Tracks
router.post("/:id/tracks", playlistController.addTrack); // Body: { trackId: "..." }
router.delete("/:id/tracks/:trackId", playlistController.removeTrack);

export default router;
