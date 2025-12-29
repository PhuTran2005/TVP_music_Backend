import { z } from "zod";
import {
  booleanSchema,
  collaboratorsSchema,
  emptyToUndefined,
  objectIdSchema,
  tagsSchema,
  trackIdsSchema,
} from "./common.validate"; // Giả sử bạn có common này

// Enum Types
const playlistTypeSchema = z.enum(["playlist", "album", "radio", "mix"]);
const visibilitySchema = z.enum(["public", "private", "unlisted"]);

// --- 1. CREATE PLAYLIST ---
export const createPlaylistSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1).max(100),
    description: z.string().max(1000).optional(),

    tracks: trackIdsSchema.optional(), // List bài hát khởi tạo
    tags: tagsSchema.default([]).optional(),
    collaborators: collaboratorsSchema.optional(),
    // 🔥 New Fields
    type: playlistTypeSchema.default("playlist"),
    visibility: visibilitySchema.default("public"),
    themeColor: z
      .string()
      .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
      .optional(),

    isSystem: booleanSchema.optional(), // Admin flag
  }),
});

// --- 2. UPDATE PLAYLIST ---
export const updatePlaylistSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    title: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(1000).optional(),
    tags: tagsSchema.optional(),

    type: playlistTypeSchema.optional(),
    visibility: visibilitySchema.optional(),
    themeColor: z.string().optional(),

    isSystem: booleanSchema.optional(),

    // Cộng tác viên (Gửi mảng ID user được quyền sửa)
    collaborators: collaboratorsSchema.optional(),
  }),
});

// --- 3. GET LIST (Filter) ---
// Định nghĩa Enum khớp với Model Mongoose
const playlistTypeEnum = z.enum(["playlist", "radio", "mix"]);
const visibilityEnum = z.enum(["public", "private", "unlisted"]);

export const getPlaylistsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).default(10),

    // Xử lý chuỗi rỗng cho từ khóa
    keyword: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    tag: z.preprocess(emptyToUndefined, z.string().trim().optional()),

    // UserId: Nếu gửi chuỗi rỗng sẽ biến thành undefined để không bị lỗi Object ID
    userId: z.preprocess(emptyToUndefined, objectIdSchema.optional()),

    // 🔥 Filter Enum: Bảo vệ chặt chẽ các giá trị đầu vào
    type: z.preprocess(emptyToUndefined, playlistTypeEnum.optional()),
    visibility: z.preprocess(emptyToUndefined, visibilityEnum.optional()),

    // 🔥 Boolean Filter: Chuyển đổi chuỗi "true"/"false" từ URL thành boolean thực
    isSystem: booleanSchema.optional(),

    // 🔥 Sort mở rộng cho Playlist
    sort: z.enum(["newest", "popular", "followers", "name"]).default("newest"),
  }),
});
// --- ADD/REMOVE TRACKS SCHEMA ---
export const removeTracksToPlaylistSchema = z.object({
  params: z.object({
    playlistId: objectIdSchema, // Validate Playlist ID trên URL
  }),
  body: z.object({
    // Validate danh sách bài hát gửi lên
    // Bắt buộc là mảng, tối thiểu 1 bài, các phần tử phải là ObjectId
    trackIds: z
      .array(objectIdSchema)
      .min(1, "Vui lòng chọn ít nhất 1 bài hát")
      .max(100, "Không thể thêm quá 100 bài cùng lúc"), // Giới hạn để tránh treo server
  }),
});
export const addTracksToPlaylistSchema = z.object({
  params: z.object({
    playlistId: objectIdSchema, // Validate Playlist ID trên URL
  }),
  body: z.object({
    // Validate danh sách bài hát gửi lên
    // Bắt buộc là mảng, tối thiểu 1 bài, các phần tử phải là ObjectId
    trackIds: z
      .array(objectIdSchema)
      .min(1, "Vui lòng chọn ít nhất 1 bài hát")
      .max(100, "Không thể thêm quá 100 bài cùng lúc"), // Giới hạn để tránh treo server
  }),
});

// Export Type để dùng trong Controller/Service
export type AddTracksInput = z.infer<typeof addTracksToPlaylistSchema>["body"];
export type CreatePlaylistInput = z.infer<typeof createPlaylistSchema>["body"];
export type UpdatePlaylistInput = z.infer<typeof updatePlaylistSchema>["body"];
export type PlaylistFilterInput = z.infer<typeof getPlaylistsSchema>["query"];
