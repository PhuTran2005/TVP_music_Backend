import { Queue } from "bullmq";
import IORedis from "ioredis"; // Import IORedis
import { getRedisUrl, redisConfig } from "../config/redis";

// Tạo kết nối riêng cho Queue Producer
const connection = new IORedis(getRedisUrl(), redisConfig);

export const audioQueue = new Queue("audio-transcoding", { connection });

// ... (Phần addTranscodeJob giữ nguyên)
// ...
interface TranscodeJobData {
  trackId: string;
  fileUrl: string;
  fileName: string;
}

export const addTranscodeJob = async (data: TranscodeJobData) => {
  await audioQueue.add("transcode", data, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
    removeOnComplete: true,
  });
  console.log(`📥 Job added to queue: Track ${data.trackId}`);
};
