import { Worker, Job } from "bullmq";
import IORedis from "ioredis";
import { getRedisUrl, redisConfig } from "../config/redis";
import Track from "../models/Track";
import ffmpeg from "fluent-ffmpeg";
import ffmpegPath from "ffmpeg-static";
import path from "path";
import fs from "fs";
import axios from "axios";
import dotenv from "dotenv";
import { uploadToB2 } from "../utils/b2Upload"; // Import hàm upload B2 mới

dotenv.config();

if (ffmpegPath) {
  ffmpeg.setFfmpegPath(ffmpegPath);
}

// Helper: Download file từ B2 (Tăng timeout vì B2 có thể chậm hơn Cloudinary)
async function downloadFile(url: string, outputPath: string) {
  const writer = fs.createWriteStream(outputPath);
  try {
    const response = await axios({
      url,
      method: "GET",
      responseType: "stream",
      timeout: 300000, // 60s timeout
    });
    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on("finish", () => resolve(true));
      writer.on("error", (err) => reject(err));
    });
  } catch (error) {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); // Xóa file lỗi
    throw error;
  }
}

// Helper: Lấy thời lượng
const getDuration = (filePath: string): Promise<number> => {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return resolve(0);
      const durationSec = metadata.format.duration || 0;
      resolve(Math.ceil(durationSec));
    });
  });
};

// --- REDIS CONNECTION ---
const connection = new IORedis(getRedisUrl(), {
  ...redisConfig,
  maxRetriesPerRequest: null,
});

const worker = new Worker(
  "audio-transcoding",
  async (job: Job) => {
    if (job.name !== "transcode") return;

    // folderPath giờ không quan trọng vì ta sẽ tự định nghĩa cấu trúc folder B2
    const { trackId, fileUrl } = job.data;
    console.log(`⚙️ [Worker] Processing Track: ${trackId}`);

    const tmpDir = path.join(__dirname, "../../tmp", trackId);
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    // Sửa lại đoạn lấy inputPath
    const ext = path.extname(job.data.fileName) || ".mp3"; // Lấy đuôi từ tên file gốc (cần gửi fileName trong job data)
    const inputPath = path.join(tmpDir, `input${ext}`);
    const outputHlsPath = path.join(tmpDir, "index.m3u8");
    const segmentFilename = "segment_%03d.ts"; // Định dạng tên segment: segment_001.ts

    try {
      // 1. Update Status
      await Track.findByIdAndUpdate(trackId, { status: "processing" });

      // 2. Download File từ B2
      console.log(`⬇️ [${trackId}] Downloading from B2...`);
      await downloadFile(fileUrl, inputPath);

      const realDuration = await getDuration(inputPath);
      console.log(`⏱️ Real Duration: ${realDuration}s`);

      // 3. Transcode FFmpeg
      console.log(`🔄 [${trackId}] Transcoding HLS...`);
      await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
          .outputOptions([
            "-hls_time 10",
            "-hls_list_size 0",
            "-f hls",
            "-c:a aac",
            "-b:a 128k",
            `-hls_segment_filename ${path.join(tmpDir, segmentFilename)}`, // Quan trọng để tên file đẹp
          ])
          .output(outputHlsPath)
          .on("end", () => resolve(true))
          .on("error", (err) => reject(err))
          .run();
      });

      // 4. Upload to B2 (Thay thế Cloudinary)
      // Cấu trúc folder: hls/<trackId>/...
      const targetB2Folder = `hls/${trackId}`;
      console.log(`⬆️ [${trackId}] Uploading to B2 (${targetB2Folder})...`);

      const files = fs
        .readdirSync(tmpDir)
        .filter((f) => f.endsWith(".ts") || f.endsWith(".m3u8"));

      // Upload song song (Batch 5 file)
      const CHUNK_SIZE = 5;
      let m3u8Key = "";

      for (let i = 0; i < files.length; i += CHUNK_SIZE) {
        const chunk = files.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map(async (file) => {
            const key = await uploadToB2(
              path.join(tmpDir, file),
              file,
              targetB2Folder
            );
            if (file.endsWith("index.m3u8")) m3u8Key = key;
          })
        );
        console.log(`   Uploaded batch ${Math.ceil((i + 1) / CHUNK_SIZE)}...`);
      }

      if (!m3u8Key) throw new Error("Failed to upload m3u8 playlist");

      // 5. Tạo URL cuối cùng (Kết hợp Endpoint B2)
      // Endpoint: https://s3.us-west-004.backblazeb2.com/bucket-name
      // Sau này Frontend sẽ replace domain này bằng CDN Cloudflare
      const endpoint = process.env.B2_ENDPOINT || "";
      const baseUrl = endpoint.replace(/\/$/, ""); // Bỏ dấu / cuối nếu có
      const finalHlsUrl = `${baseUrl}/${process.env.B2_BUCKET_NAME}/${m3u8Key}`;

      // 6. Update DB
      await Track.findByIdAndUpdate(trackId, {
        status: "ready",
        hlsUrl: finalHlsUrl,
        duration: realDuration > 0 ? realDuration : job.data.duration || 0,
      });

      console.log(`✅ [${trackId}] Finished Successfully!`);
    } catch (error: any) {
      console.error(`❌ [Job ${job.id}] Failed:`, error);

      // 🔥 QUAN TRỌNG: LƯU LỖI VÀO DB
      // Cắt ngắn lỗi nếu quá dài để tránh spam DB
      const errorMessage = error.message || "Unknown error occurred";
      const safeErrorMessage = errorMessage.substring(0, 500);

      await Track.findByIdAndUpdate(trackId, {
        status: "failed",
        errorReason: safeErrorMessage, // <--- Lưu lý do vào đây
      });

      // Ném lỗi tiếp để BullMQ biết job này failed (để nó tính số lần retry)
      throw error;
    } finally {
      // 7. Cleanup
      if (fs.existsSync(tmpDir)) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          console.log(`🧹 [${trackId}] Cleaned temp files`);
        } catch (e) {
          console.error("Cleanup error:", e);
        }
      }
    }
  },
  {
    connection,
    concurrency: 1,
    limiter: {
      max: 10,
      duration: 1000,
    },
  }
);

// Graceful Shutdown code... (Giữ nguyên)
const shutdown = async () => {
  console.log("Closing worker...");
  await worker.close();
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

export default worker;
