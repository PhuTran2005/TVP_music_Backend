import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { cloudinary, s3 } from "../config/storage";

// ========================================================================
// 1. XỬ LÝ CLOUDINARY (CHO ẢNH: Avatar, Cover)
// ========================================================================

/**
 * Xóa ảnh trên Cloudinary
 * @param publicIdOrUrl - Có thể là public_id hoặc URL đầy đủ
 */
export const deleteFromCloudinary = async (publicIdOrUrl: string) => {
  if (!publicIdOrUrl) return;

  try {
    let publicId = publicIdOrUrl;

    // Logic trích xuất public_id nếu đầu vào là URL
    if (publicIdOrUrl.startsWith("http")) {
      const splitUrl = publicIdOrUrl.split("/");
      const uploadIndex = splitUrl.indexOf("upload");

      if (uploadIndex !== -1) {
        let pathParts = splitUrl.slice(uploadIndex + 1);
        // Bỏ qua version (v123456)
        if (
          pathParts[0].startsWith("v") &&
          !isNaN(Number(pathParts[0].substring(1)))
        ) {
          pathParts = pathParts.slice(1);
        }
        // Bỏ đuôi file (.jpg, .png)
        const pathWithExt = pathParts.join("/");
        const lastDotIndex = pathWithExt.lastIndexOf(".");
        publicId =
          lastDotIndex !== -1
            ? pathWithExt.substring(0, lastDotIndex)
            : pathWithExt;
      }
    }

    // Xóa ảnh
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: "image", // Mặc định xóa ảnh
    });

    if (result.result === "ok") {
      console.log(`✅ [Cloudinary] Deleted: ${publicId}`);
    } else {
      console.warn(`⚠️ [Cloudinary] Delete failed: ${publicId}`, result);
    }
  } catch (error) {
    console.error(`❌ [Cloudinary] Error deleting:`, error);
  }
};

// ========================================================================
// 2. XỬ LÝ BACKBLAZE B2 (CHO AUDIO & HLS)
// ========================================================================

/**
 * Xóa 1 file đơn lẻ trên B2 (Dùng cho file MP3 gốc hoặc Ảnh Cover nếu lưu B2)
 * @param key - Đường dẫn file (Object Key). VD: tracks/slug/audio/original.mp3
 */
export const deleteFromB2 = async (key: string) => {
  if (!key) return;

  try {
    const command = new DeleteObjectCommand({
      Bucket: process.env.B2_BUCKET_NAME,
      Key: key,
    });

    await s3.send(command);
    console.log(`✅ [B2] Deleted File: ${key}`);
  } catch (error) {
    console.error(`❌ [B2] Error deleting file (${key}):`, error);
  }
};

/**
 * 🔥 QUAN TRỌNG: Xóa toàn bộ Folder trên B2 (Dùng để xóa folder HLS)
 * S3 không có lệnh xóa folder, phải List ra rồi Delete nhiều file.
 * @param prefix - Đường dẫn folder. VD: hls/track_id_123/
 */
export const deleteFolderFromB2 = async (prefix: string) => {
  if (!prefix) return;

  // Đảm bảo prefix kết thúc bằng dấu / để tránh xóa nhầm file có tên gần giống
  const folderPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;

  try {
    // 1. Liệt kê các file trong folder
    const listCommand = new ListObjectsV2Command({
      Bucket: process.env.B2_BUCKET_NAME,
      Prefix: folderPrefix,
    });

    const listResult = await s3.send(listCommand);

    if (!listResult.Contents || listResult.Contents.length === 0) {
      console.log(`ℹ️ [B2] Folder empty or not found: ${folderPrefix}`);
      return;
    }

    // 2. Tạo danh sách cần xóa
    const objectsToDelete = listResult.Contents.map((obj) => ({
      Key: obj.Key,
    }));

    // 3. Gửi lệnh xóa hàng loạt (DeleteObjects)
    const deleteCommand = new DeleteObjectsCommand({
      Bucket: process.env.B2_BUCKET_NAME,
      Delete: {
        Objects: objectsToDelete,
        Quiet: true, // Chỉ trả về lỗi nếu có
      },
    });

    await s3.send(deleteCommand);
    console.log(
      `✅ [B2] Deleted Folder: ${folderPrefix} (${objectsToDelete.length} files)`
    );
  } catch (error) {
    console.error(`❌ [B2] Error deleting folder (${folderPrefix}):`, error);
  }
};
