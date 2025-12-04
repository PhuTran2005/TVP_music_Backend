import { Worker, Job } from "bullmq";
import IORedis from "ioredis"; // <--- THÊM: Import thư viện Redis
import { getRedisUrl, redisConfig } from "../config/redis"; // <--- THÊM: Import config từ file mình đã sửa ở bước trước
import Track from "../models/Track";
import ffmpeg from "fluent-ffmpeg";
import ffmpegPath from "ffmpeg-static";
import path from "path";
import fs from "fs";
import axios from "axios";
import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

dotenv.config();

// Cấu hình đường dẫn FFmpeg
if (ffmpegPath) {
  ffmpeg.setFfmpegPath(ffmpegPath);
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Hàm helper: Download file
async function downloadFile(url: string, outputPath: string) {
  const writer = fs.createWriteStream(outputPath);
  const response = await axios({
    url,
    method: "GET",
    responseType: "stream",
  });
  response.data.pipe(writer);

  return new Promise((resolve, reject) => {
    writer.on("finish", () => resolve(true));
    writer.on("error", reject);
  });
}

// --- PHẦN QUAN TRỌNG: TẠO KẾT NỐI REDIS RIÊNG CHO WORKER ---
// Worker cần kết nối riêng kiểu blocking, không được dùng chung với Producer
const connection = new IORedis(getRedisUrl(), redisConfig);

const worker = new Worker(
  "audio-transcoding",
  async (job: Job) => {
    const { trackId, fileUrl } = job.data;
    console.log(`⚙️ Processing job for Track: ${trackId}`);

    const tmpDir = path.join(__dirname, "../../tmp", trackId);
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    const inputPath = path.join(tmpDir, "input.mp3");
    const outputHlsPath = path.join(tmpDir, "index.m3u8");

    try {
      await Track.findByIdAndUpdate(trackId, { status: "processing" });

      console.log("⬇️ Downloading file...");
      await downloadFile(fileUrl, inputPath);

      console.log("🔄 Transcoding to HLS...");
      await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
          .outputOptions(["-hls_time 10", "-hls_list_size 0", "-f hls"])
          .output(outputHlsPath)
          .on("end", () => resolve(true))
          .on("error", reject)
          .run();
      });

      console.log("⬆️ Uploading segments to Cloudinary...");
      const files = fs
        .readdirSync(tmpDir)
        .filter((f) => f.endsWith(".ts") || f.endsWith(".m3u8"));

      const uploadPromises = files.map((file) => {
        const filePath = path.join(tmpDir, file);
        return cloudinary.uploader.upload(filePath, {
          resource_type: "raw",
          folder: `hls/${trackId}`,
          public_id: file, // Giữ nguyên tên file để m3u8 hiểu
          use_filename: true,
          unique_filename: false,
          overwrite: true,
        });
      });

      const results = await Promise.all(uploadPromises);

      const m3u8Result = results.find((r) =>
        r.public_id.endsWith("index.m3u8")
      );
      const m3u8Url = m3u8Result ? m3u8Result.secure_url : "";

      await Track.findByIdAndUpdate(trackId, {
        status: "ready",
        hlsUrl: m3u8Url,
      });

      console.log(`✅ Job finished for Track ${trackId}`);
    } catch (error) {
      console.error("❌ Job Failed:", error);
      await Track.findByIdAndUpdate(trackId, { status: "failed" });
      throw error;
    } finally {
      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  },
  {
    connection, // Truyền kết nối riêng vào đây
    concurrency: 1, // Chỉ xử lý 1 bài cùng lúc để tránh sập RAM
  }
);

// Bắt lỗi kết nối của riêng Worker này
worker.on("error", (err) => {
  console.error("❌ Worker Connection Error:", err);
});

export default worker;
