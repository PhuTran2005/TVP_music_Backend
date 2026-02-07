import Redis, { RedisOptions } from "ioredis";
import dotenv from "dotenv";

dotenv.config();

// 1. Hàm lấy URL
export const getRedisUrl = () => {
  if (process.env.REDIS_URL) return process.env.REDIS_URL;
  return "redis://localhost:6379";
};

const isRedisCloud = getRedisUrl().startsWith("rediss://");

// 2. Config
export const redisConfig: RedisOptions = {
  lazyConnect: true, // Server tự gọi connect() thủ công
  maxRetriesPerRequest: null, // Bắt buộc cho BullMQ
  enableReadyCheck: false,
  retryStrategy: (times) => Math.min(times * 50, 2000),
  keepAlive: 10000,
  family: 4,
  ...(isRedisCloud && {
    tls: {
      rejectUnauthorized: false,
    },
  }),
};

// 3. Khởi tạo Client
const redisClient = new Redis(getRedisUrl(), redisConfig);

// 4. Events Logging
redisClient.on("connect", () => console.log("✅ Redis connected"));
redisClient.on("ready", () => console.log("✅ Redis ready"));
redisClient.on("error", (err) => console.error("❌ Redis Error:", err));
redisClient.on("reconnecting", () => console.log("⚠️ Redis reconnecting..."));

// 5. Export
export const connectRedis = async () => {
  try {
    if (redisClient.status === "ready") return;
    await redisClient.connect();
  } catch (error) {
    console.error("Redis Connection Failed");
    throw error;
  }
};

export default redisClient;
