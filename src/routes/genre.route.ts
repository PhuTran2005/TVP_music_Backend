import express from "express";
import { protect, authorize } from "../middlewares/auth.middleware";
import { uploadImage } from "../config/multer";
import * as genreController from "../controllers/genre.controller";

const router = express.Router();

// Public: Ai cũng xem được để browse nhạc
router.get("/", genreController.getGenres);

// Admin Only: Quản lý
router.use(protect);
router.use(authorize("admin"));

router.post("/", uploadImage.single("image"), genreController.createGenre);
router.patch("/:id", uploadImage.single("image"), genreController.updateGenre);
router.delete("/:id", genreController.deleteGenre);

export default router;
