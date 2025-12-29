import Redis, { RedisOptions } from "ioredis";
import dotenv from "dotenv";

dotenv.config();

// 1. Hàm lấy URL (có fallback)
export const getRedisUrl = () => {
  if (process.env.REDIS_URL) {
    return process.env.REDIS_URL;
  }
  // Fallback cho local dev
  return "redis://localhost:6379";
};

// 2. Logic kiểm tra xem có dùng SSL không (dựa vào 'rediss://')
const isRedisCloud = getRedisUrl().startsWith("rediss://");

// 3. Export config chuẩn
export const redisConfig: RedisOptions = {
  // --- Cấu hình BullMQ ---
  // BẮT BUỘC: BullMQ yêu cầu set null để nó tự quản lý việc retry script
  maxRetriesPerRequest: null,
  enableReadyCheck: false,

  // --- Cấu hình Mạng & Kết nối ---
  // Chiến thuật thử lại khi mất kết nối (Exponential Backoff)
  retryStrategy: (times) => {
    // Thử lại sau: 50ms, 100ms, 150ms... tối đa 2s
    const delay = Math.min(times * 50, 2000);
    return delay;
  },

  // Giữ kết nối sống (Keep Alive) - Quan trọng để tránh bị Cloud đóng kết nối idle
  keepAlive: 10000, // Ping mỗi 10 giây

  // Ép dùng IPv4 (Fix lỗi ENETUNREACH trên Node 17+ ở một số môi trường như Render)
  family: 4,

  // --- Cấu hình SSL (QUAN TRỌNG CHO UPSTASH/AWS/AZURE) ---
  ...(isRedisCloud && {
    tls: {
      rejectUnauthorized: false, // Bỏ qua lỗi chứng chỉ self-signed (Thường gặp ở Upstash)
    },
  }),
};

// 4. Khởi tạo Singleton Client
// Dùng singleton để tránh tạo quá nhiều kết nối Redis gây leak memory
const redisClient = new Redis(getRedisUrl(), redisConfig);

// 5. Lắng nghe sự kiện để debug
redisClient.on("connect", () => {
  console.log("✅ Redis connected successfully");
});

redisClient.on("ready", () => {
  console.log("✅ Redis is ready to accept commands");
});

redisClient.on("error", (err) => {
  console.error("❌ Redis connection error:", err);
});

redisClient.on("reconnecting", () => {
  console.log("⚠️ Redis is reconnecting...");
});

// 6. Hàm wrapper để đảm bảo kết nối (dùng trong file khởi động server)
export const connectRedis = async () => {
  // ioredis tự động connect khi khởi tạo, nhưng hàm này giúp check trạng thái
  if (redisClient.status === "ready") return;
  // Nếu chưa connect thì chờ
  await new Promise<void>((resolve) => {
    redisClient.once("ready", () => resolve());
  });
};

export default redisClient;
