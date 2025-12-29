import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import { S3Client } from "@aws-sdk/client-s3";
import multerS3 from "multer-s3";
import path from "path";
import slugify from "slugify";
import dotenv from "dotenv";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";

dotenv.config();

// ========================================================================
// 1. CẤU HÌNH CLIENT (Cloudinary & Backblaze B2)
// ========================================================================

// A. Cloudinary Config
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// B. Backblaze B2 Config (S3 Compatible)
const s3 = new S3Client({
  endpoint: process.env.B2_ENDPOINT, // https://s3.us-west-004.backblazeb2.com
  region: process.env.B2_REGION || "us-west-004",
  credentials: {
    accessKeyId: process.env.B2_KEY_ID as string,
    secretAccessKey: process.env.B2_APP_KEY as string,
  },
  forcePathStyle: false, // B2 khuyến nghị false
});

// ========================================================================
// 2. HELPER FUNCTIONS
// ========================================================================

const generateSlug = (text: string) =>
  slugify(text || `file-${Date.now()}`, {
    lower: true,
    strict: true,
    locale: "vi",
  });

// ========================================================================
// 3. STORAGE ENGINES
// ========================================================================

/**
 * ENGINE 1: CLOUDINARY STORAGE
 * Dùng cho: Artist Avatar, Artist Cover, User Avatar, Playlist Cover...
 */
const cloudinaryStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    // Prefix folder chung
    let folderName = "music-app/images";
    let transformation = [{ width: 1000, crop: "limit" }]; // Mặc định limit 1000px

    // Logic folder & resize theo từng loại field
    if (file.fieldname === "avatar") {
      folderName = "music-app/avatars";
      transformation = [{ width: 500, crop: "fill" }]; // Avatar vuông
    } else if (file.fieldname === "coverImage") {
      folderName = "music-app/covers";
      transformation = [{ width: 1280, crop: "limit" }]; // Cover ngang
    }

    return {
      folder: folderName,
      resource_type: "image",
      allowed_formats: ["jpg", "png", "jpeg", "webp"],
      public_id: `${generateSlug(
        path.parse(file.originalname).name
      )}-${Date.now()}`,
      transformation: transformation,
    };
  },
});

/**
 * ENGINE 2: S3 STORAGE (BACKBLAZE B2)
 * Dùng cho: TRACKS (Audio + Cover Image của Track)
 * Lý do gộp Cover Track vào đây: Multer không hỗ trợ dùng 2 storage engine khác nhau
 * trong cùng 1 request upload.fields(). Để API tạo Track ổn định, ta lưu cả 2 lên B2.
 */
const b2Storage = multerS3({
  s3: s3,
  bucket: process.env.B2_BUCKET_NAME as string,
  contentType: multerS3.AUTO_CONTENT_TYPE,
  acl: "public-read",
  metadata: (req, file, cb) => {
    cb(null, {
      fieldName: file.fieldname,
      originalName: file.originalname,
    });
  },
  key: (req: any, file, cb) => {
    // Tạo folder theo Slug bài hát (nếu có title trong body) hoặc ID
    const rawTitle = req.body.title || "untitled";
    const trackSlug = generateSlug(rawTitle);

    // Phân loại sub-folder
    const typeFolder = file.mimetype.startsWith("audio") ? "audio" : "covers";
    const ext = path.extname(file.originalname);

    // Cấu trúc: tracks/son-tung-mtp/audio/1715482...mp3
    const finalPath = `tracks/${trackSlug}/${typeFolder}/${Date.now()}${ext}`;
    cb(null, finalPath);
  },
});

// ========================================================================
// 4. MIDDLEWARES EXPORT
// ========================================================================

/**
 * A. UPLOAD TRACK (Hybrid Strategy - Implementation)
 * - Audio -> B2 (Bắt buộc)
 * - Cover -> B2 (Đi kèm Audio để đảm bảo tính toàn vẹn của request)
 */
export const uploadTrackFiles = multer({
  storage: b2Storage, // Dùng B2 làm kho chính
  limits: {
    fileSize: 200 * 1024 * 1024, // 200MB (Cho phép file nhạc chất lượng cao)
  },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === "audio") {
      if (
        file.mimetype.startsWith("audio/") ||
        file.mimetype === "application/octet-stream"
      ) {
        cb(null, true);
      } else {
        cb(new ApiError(httpStatus.BAD_REQUEST, "File Audio không hợp lệ"));
      }
    } else if (file.fieldname === "coverImage") {
      if (file.mimetype.startsWith("image/")) {
        cb(null, true);
      } else {
        cb(new ApiError(httpStatus.BAD_REQUEST, "File Ảnh không hợp lệ"));
      }
    } else {
      cb(new ApiError(httpStatus.BAD_REQUEST, "Unexpected field"));
    }
  },
}).fields([
  { name: "audio", maxCount: 1 },
  { name: "coverImage", maxCount: 1 },
]);

/**
 * B. UPLOAD ARTIST / USER IMAGES
 * - Toàn bộ Ảnh -> Cloudinary (Để tận dụng CDN ảnh & Resize)
 */
export const uploadImages = multer({
  storage: cloudinaryStorage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new ApiError(httpStatus.BAD_REQUEST, "Chỉ chấp nhận file ảnh"));
    }
  },
});

// Helper cụ thể cho các route khác nhau
export const uploadArtistFiles = uploadImages.fields([
  { name: "avatar", maxCount: 1 },
  { name: "coverImage", maxCount: 1 },
  { name: "gallery", maxCount: 5 },
]);

export const uploadUserAvatar = uploadImages.single("avatar");

// Export client để dùng cho việc xóa file
export { s3, cloudinary };
