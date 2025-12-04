import express from "express";
import {
  protect,
  authorize,
  optionalAuth,
} from "../middlewares/auth.middleware";
import { uploadTrackFiles } from "../config/multer"; // Tận dụng middleware mixed hoặc tạo mới
import * as artistController from "../controllers/artist.controller";
import multer from "multer";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import { v2 as cloudinary } from "cloudinary";
import path from "path";

const router = express.Router();

// Config Multer riêng cho Artist (Avatar + Cover)
const artistStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    return {
      folder: "music-app-artists",
      resource_type: "image",
      public_id: `artist-${file.fieldname}-${Date.now()}`,
    };
  },
});
const uploadArtistImages = multer({ storage: artistStorage }).fields([
  { name: "avatar", maxCount: 1 },
  { name: "coverImage", maxCount: 1 },
]);

// --- PUBLIC ---
router.get("/", artistController.getArtists);
router.get("/:id", optionalAuth, artistController.getArtistDetail); // id có thể là slug

// --- PROTECTED ---
router.use(protect);

// Artist tự quản lý
router.get("/me/profile", authorize("artist"), artistController.getMeArtist);
router.patch(
  "/me/profile",
  authorize("artist"),
  uploadArtistImages, // Upload Avatar & Cover
  artistController.updateMyArtistProfile
);

export default router;
