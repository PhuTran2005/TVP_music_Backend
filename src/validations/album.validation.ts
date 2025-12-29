import { z } from "zod";
import {
  booleanSchema,
  emptyToUndefined,
  genreIdsSchema,
  objectIdSchema,
  optionalObjectIdSchema,
  tagsSchema,
} from "./common.validate"; // Helper chung của bạn
import { is } from "zod/v4/locales";

// Helper validate màu Hex
const hexColorSchema = z
  .string()
  .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, "Mã màu không hợp lệ");

// --- 1. CREATE ALBUM SCHEMA ---
export const createAlbumSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1, "Tên album là bắt buộc").max(150),
    description: z.string().max(2000).optional(),

    // Artist
    artist: objectIdSchema.optional(),

    // 🔥 New Production Fields
    label: z.string().trim().max(100).optional(), // Hãng đĩa
    upc: z.string().trim().max(50).optional(), // Mã vạch
    copyright: z.string().trim().max(200).optional(), // Bản quyền
    themeColor: hexColorSchema.optional().default("#1db954"),

    // Date & Type
    releaseDate: z.coerce.date().optional(),
    type: z.enum(["album", "single", "ep", "compilation"]).default("album"),

    genreIds: genreIdsSchema,
    tags: tagsSchema.default([]).optional(), // Tags tìm kiếm

    isPublic: booleanSchema.default(false),
  }),
});

// --- 2. UPDATE ALBUM SCHEMA ---
export const updateAlbumSchema = z.object({
  params: z.object({
    id: objectIdSchema,
  }),
  body: z.object({
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().max(2000).optional(),
    artist: objectIdSchema.optional(),

    // 🔥 New Fields Update
    label: z.string().trim().max(100).optional(),
    upc: z.string().trim().max(50).optional(),
    copyright: z.string().trim().max(200).optional(),
    themeColor: hexColorSchema.optional(),

    releaseDate: z.coerce.date().optional(),
    type: z.enum(["album", "single", "ep", "compilation"]).optional(),

    genreIds: genreIdsSchema.optional(),
    tags: tagsSchema.default([]).optional(),
    isPublic: booleanSchema.optional(),
  }),
});

// --- 3. GET ALBUMS SCHEMA (Filter) ---
export const getAlbumsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),

    // ✅ Keyword: Tự động biến "" thành undefined
    keyword: z.preprocess(emptyToUndefined, z.string().trim().optional()),

    // ✅ Artist/Genre: Dùng schema chuẩn đã định nghĩa ở Bước 1
    artistId: optionalObjectIdSchema,
    genreId: optionalObjectIdSchema,
    isPublic: booleanSchema.optional(),
    // ✅ Year: Preprocess số
    year: z.preprocess(
      emptyToUndefined,
      z.coerce.number().min(1900).optional()
    ),
    type: z.enum(["album", "single", "ep", "compilation"]).optional(),

    // Sort mở rộng
    sort: z.enum(["newest", "oldest", "popular", "name"]).default("newest"),
  }),
});

export type CreateAlbumInput = z.infer<typeof createAlbumSchema>["body"];
export type UpdateAlbumInput = z.infer<typeof updateAlbumSchema>["body"];
export type AlbumFilterInput = z.infer<typeof getAlbumsSchema>["query"];
