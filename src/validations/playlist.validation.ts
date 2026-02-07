import { z } from "zod";
import {
  booleanSchema,
  collaboratorsSchema,
  emptyToUndefined,
  objectIdSchema,
  tagsSchema,
  // Giả sử trackIdsSchema là z.array(objectIdSchema)
} from "./common.validate";

// --- ENUMS ---
const playlistTypeValues = ["playlist", "album", "radio", "mix"] as const;
const visibilityValues = ["public", "private", "unlisted"] as const;

const playlistTypeSchema = z.enum(playlistTypeValues);
const visibilitySchema = z.enum(visibilityValues);

// --- 1. CREATE PLAYLIST ---
export const createPlaylistSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1, "Tiêu đề không được để trống").max(100),
    description: z.string().max(2000).optional(),

    // ⏰ Hẹn giờ Public (ISO String: "2024-12-01T00:00:00Z")
    publishAt: z
      .string()
      .datetime({ message: "Ngày giờ không hợp lệ" })
      .optional(),

    // tracks ban đầu (nếu có)
    tracks: z.array(objectIdSchema).optional(),

    tags: tagsSchema.default([]).optional(),
    collaborators: collaboratorsSchema.optional(), // Mảng User ID

    type: playlistTypeSchema.default("playlist"),
    visibility: visibilitySchema.default("public"),

    themeColor: z
      .string()
      .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, "Mã màu Hex không hợp lệ")
      .optional(),

    isSystem: booleanSchema.optional(), // Chỉ Admin mới set được cái này (Controller check)
  }),
});

// --- 2. UPDATE PLAYLIST (METADATA) ---
// Dùng cho PATCH /:id -> Chỉ sửa thông tin chung, không sửa danh sách bài hát
export const updatePlaylistSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    title: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(2000).optional(),
    tags: tagsSchema.optional(),

    // ⏰ Cho phép sửa giờ Public
    publishAt: z.string().datetime().optional(),

    type: playlistTypeSchema.optional(),
    visibility: visibilitySchema.optional(),
    themeColor: z.string().optional(),
    isSystem: booleanSchema.optional(),
    collaborators: collaboratorsSchema.optional(),
  }),
});

// --- 3. REORDER TRACKS (KÉO THẢ) ---
// 🔥 Dùng cho PUT /:id/tracks -> Thay thế toàn bộ thứ tự bài hát
export const updatePlaylistTracksSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    // Mảng ID bài hát theo thứ tự MỚI
    trackIds: z
      .array(objectIdSchema)
      .min(0) // Cho phép rỗng (xóa hết bài)
      .max(500, "Playlist giới hạn tối đa 500 bài hát"),
  }),
});

// --- 4. GET LIST (FILTER) ---
export const getPlaylistsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(50).default(10),

    keyword: z.preprocess(emptyToUndefined, z.string().trim().optional()),

    // Hỗ trợ tìm theo tags (ví dụ ?tags=Chill)
    tags: z.preprocess(emptyToUndefined, z.string().trim().optional()),

    userId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),

    type: z.preprocess(emptyToUndefined, playlistTypeSchema.optional()),
    visibility: z.preprocess(emptyToUndefined, visibilitySchema.optional()),

    isSystem: booleanSchema.optional(),

    // Sort options
    sort: z
      .enum(["newest", "popular", "followers", "name", "oldest"])
      .default("newest"),
  }),
});

// --- 5. TRACK MANAGEMENT ---

// A. Batch Add (Thêm nhiều bài)
export const addTracksToPlaylistSchema = z.object({
  params: z.object({
    playlistId: objectIdSchema,
  }),
  body: z.object({
    trackIds: z
      .array(objectIdSchema)
      .min(1, "Vui lòng chọn ít nhất 1 bài hát")
      .max(100, "Không thể thêm quá 100 bài cùng lúc"),
  }),
});

// B. Batch Remove (Xóa nhiều bài - API DELETE /:playlistId/tracks)
export const removeTracksToPlaylistSchema = z.object({
  params: z.object({
    playlistId: objectIdSchema,
  }),
  body: z.object({
    trackIds: z
      .array(objectIdSchema)
      .min(1, "Vui lòng chọn ít nhất 1 bài hát để xóa"),
  }),
});

// C. Single Remove (Xóa 1 bài - API DELETE /:playlistId/tracks/:trackId)
// 🔥 Schema mới để validate params của route xóa 1 bài
export const removeTrackSchema = z.object({
  params: z.object({
    playlistId: objectIdSchema,
    trackId: objectIdSchema,
  }),
});

// --- EXPORT TYPES ---
export type CreatePlaylistInput = z.infer<typeof createPlaylistSchema>["body"];
export type UpdatePlaylistInput = z.infer<typeof updatePlaylistSchema>["body"];
export type UpdatePlaylistTracksInput = z.infer<
  typeof updatePlaylistTracksSchema
>["body"]; // Type cho Reorder
export type PlaylistFilterInput = z.infer<typeof getPlaylistsSchema>["query"];
