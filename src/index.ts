// src/index.ts
import dotenv from "dotenv";
// 1. Load env đầu tiên
dotenv.config();

import http from "http";
import mongoose from "mongoose";
import app from "./app"; // Import app từ file trên
import redisClient, { connectRedis } from "./config/redis"; // Import hàm connect Redis
import "./queue/worker"; // Khởi động Worker Queue
import { initSocket } from "./socket";
import { initCronJobs } from "./cron";

const startServer = async () => {
  try {
    // 2. Kết nối Redis (Quan trọng để chạy trước)
    await connectRedis();
    console.log("✅ Redis connected successfully");

    // 3. Kết nối MongoDB
    await mongoose.connect(process.env.MONGO_URI as string);
    console.log("✅ MongoDB connected successfully");

    // 4. Tạo HTTP Server bọc lấy Express App
    // (Bắt buộc phải làm thế này mới chạy được Socket.IO)
    const server = http.createServer(app);

    // 5. Khởi tạo Socket.IO
    initSocket(server);
    console.log("✅ Socket.IO initialized");
    initCronJobs();
    // 6. Chạy Server
    const PORT = process.env.PORT || 8000;
    server.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
    });

    // (Optional) Xử lý tắt server mượt mà
    const exitHandler = () => {
      if (server) {
        server.close(async () => {
          console.log("Server closed");

          // Đóng kết nối Database an toàn
          await mongoose.disconnect();
          await redisClient.quit(); // Đóng Redis
          console.log("Database connections closed");

          process.exit(1);
        });
      } else {
        process.exit(1);
      }
    };

    process.on("uncaughtException", (err) => {
      console.error(err);
      exitHandler();
    });
    process.on("unhandledRejection", (err) => {
      console.error(err);
      exitHandler();
    });
  } catch (error) {
    console.error("❌ Server startup failed:", error);
    process.exit(1);
  }
};

startServer();
