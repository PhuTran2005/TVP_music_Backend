import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";

// ✅ 1. QUAN TRỌNG NHẤT: Load biến môi trường NGAY LẬP TỨC ở đầu file
dotenv.config();

// ✅ 2. Sau đó mới được import các file khác (vì chúng cần dùng biến env)
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import morgan from "morgan";
import httpStatus from "http-status";
import cookieParser from "cookie-parser";
import passport from "passport";

// ✅ 3. Import cấu hình Passport SAU KHI đã load dotenv
import "./config/passport";

import connectDB from "./config/db";
import { errorHandler } from "./middlewares/error.middleware";
import { apiLimiter } from "./middlewares/rateLimiter";
import ApiError from "./utils/ApiError";
import routes from "./routes/index"; // Import file tổng
import "./queue/worker";

// 4. Connect DB
connectDB();

const app = express();

// Middlewares Global
app.use(morgan("dev"));
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173", // Chỉ cho phép Frontend của bạn
    credentials: true, // Cho phép gửi Cookie/Header xác thực
    methods: ["GET", "POST", "PUT", "DELETE"], // Các method cho phép
    allowedHeaders: ["Content-Type", "Authorization"], // Các header cho phép
  })
);
app.use(compression());

// Body parser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Auth Middlewares
app.use(cookieParser());
app.use(passport.initialize());

// Rate Limit
app.use("/api", apiLimiter);

// Routes
app.get("/", (req, res) => {
  res.send("🎵 Music Streaming Backend System Ready!");
});

// Mount toàn bộ API vào /api
app.use("/api", routes);

// Handle 404
app.use((req: Request, res: Response, next: NextFunction) => {
  next(new ApiError(httpStatus.NOT_FOUND, "Not found"));
});

// Global Error Handler
app.use(errorHandler);

// Start Server
const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
