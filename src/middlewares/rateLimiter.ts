import rateLimit from "express-rate-limit";

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 phút
  max: 100, // Giới hạn 100 request
  standardHeaders: true,
  legacyHeaders: false,
  message: "Quá nhiều request từ IP này, vui lòng thử lại sau 15 phút!",
});
