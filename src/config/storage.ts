import { v2 as cloudinary } from "cloudinary";
import { S3Client } from "@aws-sdk/client-s3";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import multerS3 from "multer-s3";
import path from "path";
import slugify from "slugify";
import dotenv from "dotenv";

dotenv.config();

// ========================================================================
// 1. KHỞI TẠO CLIENT
// ========================================================================

// A. Cloudinary Client
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// B. Backblaze B2 Client (S3 Compatible)
const s3 = new S3Client({
  endpoint: process.env.B2_ENDPOINT,
  region: process.env.B2_REGION || "us-west-004",
  credentials: {
    accessKeyId: process.env.B2_KEY_ID as string,
    secretAccessKey: process.env.B2_APP_KEY as string,
  },
  forcePathStyle: false, // B2 bắt buộc false
});

// ========================================================================
// 2. HELPER: SLUG GENERATOR
// ========================================================================
const generateSlug = (text: string) =>
  slugify(text || `file-${Date.now()}`, {
    lower: true,
    strict: true,
    locale: "vi",
  });

// ========================================================================
// 3. STORAGE ENGINES (Dùng cho Multer)
// ========================================================================

/**
 * ENGINE 1: CLOUDINARY STORAGE
 * Dùng cho: Artist Avatar, Artist Cover, User Avatar, Playlist Cover
 */
const cloudinaryStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    let folderName = "music-app/images";
    let transformation = [{ width: 1000, crop: "limit" }];

    // Phân loại folder theo fieldname
    if (file.fieldname === "avatar") {
      folderName = "music-app/avatars";
      transformation = [{ width: 500, crop: "fill" }];
    } else if (file.fieldname === "coverImage") {
      folderName = "music-app/covers";
      transformation = [{ width: 1280, crop: "limit" }];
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
 * Dùng cho: TRACKS (Audio + Cover đi kèm)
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
    const rawTitle = req.body.title || "untitled";
    const trackSlug = generateSlug(rawTitle);

    // Sub-folder: audio hoặc covers
    const typeFolder = file.mimetype.startsWith("audio") ? "audio" : "covers";
    const ext = path.extname(file.originalname);

    // Path: tracks/ten-bai-hat/audio/timestamp.mp3
    const finalPath = `tracks/${trackSlug}/${typeFolder}/${Date.now()}${ext}`;
    cb(null, finalPath);
  },
});

// ========================================================================
// 4. EXPORT
// ========================================================================
export { s3, cloudinary, cloudinaryStorage, b2Storage };
