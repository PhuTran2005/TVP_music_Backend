import express from "express";
import { protect, authorize } from "../middlewares/auth.middleware";
import * as userController from "../controllers/user.controller";
import { uploadImage } from "../config/multer";

const router = express.Router();

// --- PUBLIC ROUTES (Ai cũng xem được profile người khác) ---
router.get("/:id/profile", userController.getPublicProfile);

// --- PROTECTED ROUTES (Phải đăng nhập) ---
router.use(protect);

router.patch(
  "/profile",
  uploadImage.single("avatar"),
  userController.updateProfile
);
router.post("/change-password", userController.changePassword);
router.post("/:id/follow", userController.followUser); // Follow người khác

// --- ADMIN ROUTES ---
router.get("/", authorize("admin"), userController.getUsers);
router.post("/:id/block", authorize("admin"), userController.toggleBlock);

export default router;
