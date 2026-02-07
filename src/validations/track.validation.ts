import { z } from "zod";
import {
  booleanSchema,
  genreIdsSchema,
  nullableObjectIdSchema,
  objectIdSchema,
  tagsSchema,
} from "./common.validate";
import status from "http-status";

// --- 1. CREATE TRACK SCHEMA ---
export const createTrackSchema = z.object({
  body: z.object({
    // Basic Info
    title: z.string().trim().min(1, "Tiêu đề là bắt buộc").max(150),
    description: z.string().max(2000).optional(),

    // Relations
    artistId: objectIdSchema,
    featuringArtistIds: genreIdsSchema.optional(),
    albumId: nullableObjectIdSchema,
    genreIds: genreIdsSchema,

    // 🔥 NEW METADATA FIELDS (Production Standard)
    trackNumber: z.coerce.number().min(1).default(1),
    diskNumber: z.coerce.number().min(1).default(1),
    releaseDate: z.coerce.date().optional(), // "2024-01-01" -> Date Object

    isExplicit: booleanSchema.default(false), // Nhãn E (Explicit Content)

    copyright: z.string().trim().max(200).optional(),
    isrc: z.string().trim().max(20).optional(), // Mã định danh quốc tế
    lyrics: z.string().optional(), // Lời bài hát
    tags: tagsSchema.default([]).optional(), // Tags tìm kiếm ["Pop", "Chill"]

    // Technical
    duration: z.coerce.number().min(0).default(0),
    isPublic: booleanSchema,
  }),
});

// --- 2. UPDATE TRACK SCHEMA ---
export const updateTrackSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().max(2000).optional(),

    isPublic: booleanSchema.optional(),

    albumId: nullableObjectIdSchema,
    genreIds: genreIdsSchema.optional(),
    featuringArtistIds: genreIdsSchema.optional(),
    tags: tagsSchema.default([]).optional(),

    // Update Metadata
    trackNumber: z.coerce.number().min(1).optional(),
    diskNumber: z.coerce.number().min(1).optional(),
    releaseDate: z.coerce.date().optional(),
    isExplicit: booleanSchema.optional(),
    copyright: z.string().trim().max(200).optional(),
    isrc: z.string().trim().max(20).optional(),
    lyrics: z.string().optional(),

    duration: z.coerce.number().min(0).optional(),
  }),
});
// --- 3. CHANGE STATUS SCHEMA ---
export const changeStatusSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    status: z.enum(["pending", "ready", "failed", "processing"]),
  }),
});
// --- 4. BULK UPDATE SCHEMA (🔥 NEW) ---
export const bulkUpdateTracksSchema = z.object({
  body: z.object({
    // 1. Danh sách ID bài hát cần sửa (Bắt buộc)
    trackIds: z
      .array(objectIdSchema)
      .min(1, "Vui lòng chọn ít nhất 1 bài hát")
      .max(
        100,
        "Giới hạn chỉnh sửa tối đa 100 bài hát cùng lúc để đảm bảo hiệu năng"
      ),

    // 2. Object chứa các thông tin cần thay đổi
    updates: z
      .object({
        // Album: Cho phép null để "Gỡ bài hát khỏi Album"
        albumId: nullableObjectIdSchema.optional(),

        // Genre: Thay thế toàn bộ danh sách thể loại cũ
        genreIds: genreIdsSchema.optional(),

        // Tags: Thay thế tags cũ
        tags: tagsSchema.optional(),

        // Hiển thị/Ẩn
        isPublic: booleanSchema.optional(),

        // Trạng thái: Dành cho Admin muốn duyệt nhanh hoặc gỡ bài lỗi
        status: z.enum(["pending", "ready", "failed", "processing"]).optional(),
      })
      // 🔥 Validate nâng cao: Bắt buộc phải có ít nhất 1 trường để update
      // Tránh trường hợp gửi request rỗng làm tốn tài nguyên DB
      .refine(
        (data) => {
          // Kiểm tra xem có key nào khác undefined không
          return Object.values(data).some((value) => value !== undefined);
        },
        {
          message:
            "Phải chọn ít nhất một thông tin để cập nhật (Album, Tags, Genre...)",
        }
      ),
  }),
});

// --- 5. GET TRACKS SCHEMA (Filter) ---
export const getTracksSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
    keyword: z.string().trim().optional(),

    artistId: objectIdSchema.optional(),
    albumId: objectIdSchema.optional(),
    genreId: objectIdSchema.optional(),

    status: z.enum(["pending", "ready", "failed", "processing"]).optional(),

    // Sort Options (Nâng cao)
    sort: z.enum(["newest", "oldest", "popular", "name"]).default("newest"),
  }),
});

// --- EXPORT TYPES ---
export type CreateTrackInput = z.infer<typeof createTrackSchema>["body"];
export type UpdateTrackInput = z.infer<typeof updateTrackSchema>["body"];
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>["body"];
export type BulkUpdateTrackInput = z.infer<
  typeof bulkUpdateTracksSchema
>["body"];
export type TrackFilterInput = z.infer<typeof getTracksSchema>["query"];
