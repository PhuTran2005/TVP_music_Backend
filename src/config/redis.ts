import { RedisOptions } from "ioredis";
import dotenv from "dotenv";

dotenv.config();

// Chỉ export cấu hình, không tạo connection ngay tại đây
export const redisConfig: RedisOptions = {
  // Tự động phân tích URL: rediss:// -> bật TLS, redis:// -> thường
  // Nếu bạn dùng chuỗi URL trong .env thì ioredis tự hiểu
  maxRetriesPerRequest: null, // Bắt buộc cho BullMQ
  enableReadyCheck: false,
};

// Hàm tiện ích để lấy URL từ env (để code gọn hơn)
export const getRedisUrl = () => {
  return process.env.REDIS_URL || "redis://localhost:6379";
};
