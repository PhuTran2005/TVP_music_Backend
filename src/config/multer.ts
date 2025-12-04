import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import path from "path";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import dotenv from "dotenv";

// Load biến môi trường
dotenv.config();

// 1. Cấu hình Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ========================================================================
// CẤU HÌNH HỖN HỢP (TRACK + COVER)
// ========================================================================
const mixedStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    // 1. Xử lý File Nhạc
    if (file.fieldname === "audio") {
      return {
        folder: "music-app-inputs",
        resource_type: "video", // Cloudinary coi Audio là video
        format: "mp3",
        public_id: `track-${Date.now()}-${path.parse(file.originalname).name}`,
      };
    }
    // 2. Xử lý File Ảnh Bìa
    else if (file.fieldname === "coverImage") {
      return {
        folder: "music-app-images/covers",
        resource_type: "image",
        allowed_formats: ["jpg", "png", "webp", "jpeg"],
        public_id: `cover-${Date.now()}-${path.parse(file.originalname).name}`,
        transformation: [{ width: 500, height: 500, crop: "limit" }], // Resize nhẹ
      };
    }

    // Fallback (Không nên xảy ra nếu config đúng)
    throw new ApiError(httpStatus.BAD_REQUEST, "Unknown field name");
  },
});

export const uploadTrackFiles = multer({
  storage: mixedStorage,
  limits: {
    fileSize: 100 * 1024 * 1024, // Tổng dung lượng tối đa 100MB (cho cả 2 file)
  },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === "audio") {
      if (file.mimetype.startsWith("audio/")) cb(null, true);
      else cb(new ApiError(httpStatus.BAD_REQUEST, "File Audio không hợp lệ"));
    } else if (file.fieldname === "coverImage") {
      if (file.mimetype.startsWith("image/")) cb(null, true);
      else cb(new ApiError(httpStatus.BAD_REQUEST, "File Ảnh không hợp lệ"));
    } else {
      cb(new ApiError(httpStatus.BAD_REQUEST, "Trường upload không xác định"));
    }
  },
}).fields([
  { name: "audio", maxCount: 1 }, // Bắt buộc 1 file nhạc
  { name: "coverImage", maxCount: 1 }, // Tùy chọn 1 ảnh bìa
]);

// (Giữ lại uploadImage và uploadAudio lẻ nếu cần dùng ở chỗ khác)
// ========================================================================
// A. CẤU HÌNH CHO AUDIO (Nhạc)
// ========================================================================
const audioStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    return {
      folder: "music-app-inputs", // Folder chứa nhạc gốc
      resource_type: "video", // QUAN TRỌNG: Cloudinary coi Audio là video
      format: "mp3", // Ép kiểu về mp3 hoặc giữ nguyên
      public_id: `track-${Date.now()}-${path.parse(file.originalname).name}`,
    };
  },
});

export const uploadAudio = multer({
  storage: audioStorage,
  limits: {
    fileSize: 50 * 1024 * 1024, // Max 50MB cho file nhạc
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      "audio/mpeg",
      "audio/wav",
      "audio/flac",
      "audio/mp4",
      "audio/x-m4a",
    ];

    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(
        new ApiError(
          httpStatus.BAD_REQUEST,
          "❌ Invalid file type! Only MP3, WAV, FLAC, M4A are allowed."
        )
      );
    }
  },
});

// ========================================================================
// B. CẤU HÌNH CHO IMAGE (Avatar, Cover Art)
// ========================================================================
const imageStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    return {
      folder: "music-app-images", // Folder chứa ảnh
      resource_type: "image", // Loại là ảnh
      allowed_formats: ["jpg", "png", "jpeg", "webp"],
      public_id: `img-${Date.now()}-${path.parse(file.originalname).name}`,
      // Tự động resize ảnh nếu quá to (Tối ưu cho Avatar)
      transformation: [{ width: 800, height: 800, crop: "limit" }],
    };
  },
});

export const uploadImage = multer({
  storage: imageStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // Max 5MB cho ảnh
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(
        new ApiError(
          httpStatus.BAD_REQUEST,
          "❌ Invalid file type! Only image files (JPG, PNG, WEBP) are allowed."
        )
      );
    }
  },
});
