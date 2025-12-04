import express from "express";
import {
  register,
  login,
  verifyEmail,
  refreshAccessToken,
  logout,
  resendOtp,
  getMe,
  forgotPassword,
  resetPassword,
} from "../controllers/auth.controller";
import validate from "../middlewares/validate"; // Middleware Zod
import {
  googleAuth,
  googleCallbackHandler,
} from "../controllers/auth.controller";
import passport from "passport";
import { protect } from "../middlewares/auth.middleware";
// Bạn nhớ tạo file validation Zod cho các body này nhé (email, password...)

const router = express.Router();

router.get("/google", googleAuth);
router.get("/me", protect, getMe);
// Route callback (Cần thêm middleware của passport để nó parse dữ liệu từ Google)
router.get(
  "/google/callback",
  passport.authenticate("google", {
    session: false,
    failureRedirect: "/login",
  }),
  googleCallbackHandler
);
router.post("/register", register);
router.post("/verify-email", verifyEmail);
router.post("/login", login);
router.post("/refresh-token", refreshAccessToken);
router.post("/logout", logout);
router.post("/resend-otp", resendOtp);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password/:token", resetPassword);
export default router;
