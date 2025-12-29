import { Queue } from "bullmq";
import IORedis from "ioredis";
import { getRedisUrl, redisConfig } from "../config/redis";

// Kết nối Redis (Local hoặc Upstash tùy môi trường .env)
const connection = new IORedis(getRedisUrl(), {
  ...redisConfig,
  maxRetriesPerRequest: null,
});

export const audioQueue = new Queue("audio-transcoding", { connection });

interface TranscodeJobData {
  trackId: string;
  fileUrl: string; // URL file gốc trên B2
  fileName: string;
  duration: number;
}

export const addTranscodeJob = async (data: TranscodeJobData) => {
  await audioQueue.add("transcode", data, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
    removeOnComplete: true,
    removeOnFail: false,
  });
  console.log(`📥 Job added to queue: Track ${data.trackId}`);
};
