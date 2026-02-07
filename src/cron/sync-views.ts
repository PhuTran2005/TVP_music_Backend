import cron from "node-cron";
import redis from "../config/redis";
import Track from "../models/Track";

let isSyncing = false;
const BATCH_SIZE = 500;

export const startViewSyncJob = () => {
  // Config timezone để chạy đúng giờ VN nếu cần, hoặc để UTC cũng được nhưng phải nắm rõ
  cron.schedule(
    "*/5 * * * *",
    async () => {
      // 1. Concurrency Guard
      if (isSyncing) {
        console.log("⚠️ [SyncView] Previous job running. Skip.");
        return;
      }

      isSyncing = true;
      console.log("⏳ [SyncView] Starting sync...");
      const startTime = Date.now();

      try {
        // 2. Sử dụng Async Iterator (Cách chuẩn nhất để loop Stream)
        const stream = redis.scanStream({
          match: "track:views:*",
          count: 100,
        });

        let keysBatch: string[] = [];

        // 🔥 THAY ĐỔI LỚN: Dùng vòng lặp for await thay vì .on('data')
        // Node.js sẽ tự động đợi (await) xử lý xong mới lấy chunk tiếp theo.
        // Không cần pause/resume thủ công -> Code an toàn hơn nhiều.
        for await (const resultKeys of stream) {
          if (resultKeys.length > 0) {
            keysBatch.push(...resultKeys);
          }

          // Nếu batch đầy thì xử lý ngay
          if (keysBatch.length >= BATCH_SIZE) {
            await processBatch(keysBatch);
            keysBatch = []; // Reset
          }
        }

        // Xử lý nốt số dư còn lại (nếu có)
        if (keysBatch.length > 0) {
          await processBatch(keysBatch);
        }

        const duration = ((Date.now() - startTime) / 1000).toFixed(2);
        console.log(`✅ [SyncView] Done in ${duration}s`);
      } catch (error) {
        console.error("❌ [SyncView] Critical Error:", error);
      } finally {
        // Luôn mở khóa ở finally để tránh Deadlock nếu code crash giữa chừng
        isSyncing = false;
      }
    },
    {
      timezone: "Asia/Ho_Chi_Minh", // Thêm cái này cho chắc
    }
  );
};

/**
 * Hàm xử lý Batch (Giữ nguyên logic của bạn vì đã rất tốt)
 */
async function processBatch(keys: string[]) {
  if (keys.length === 0) return;

  try {
    const values = await redis.mget(keys);
    const mongoOps = [];
    const redisPipeline = redis.pipeline();

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const viewStr = values[i];
      const views = parseInt(viewStr || "0");

      if (views > 0) {
        // track:views:ID -> lấy ID
        const trackId = key.split(":")[2];

        // Chuẩn bị update Mongo
        mongoOps.push({
          updateOne: {
            filter: { _id: trackId },
            update: { $inc: { playCount: views } },
          },
        });

        // Trừ view Redis
        redisPipeline.decrby(key, views);
      }
    }

    if (mongoOps.length > 0) {
      // Chạy song song Mongo và Redis để tiết kiệm thời gian
      // Dùng Promise.allSettled để nếu Mongo lỗi thì Redis không bị ảnh hưởng (hoặc ngược lại)
      // Nhưng logic an toàn nhất là: Mongo xong -> Mới trừ Redis.

      await Track.bulkWrite(mongoOps);
      await redisPipeline.exec();
    }
  } catch (error) {
    console.error(`❌ [SyncView] Batch failed (Redis keys kept safe):`, error);
    // Không throw error để vòng lặp for-await bên trên tiếp tục chạy batch kế tiếp
  }
}
