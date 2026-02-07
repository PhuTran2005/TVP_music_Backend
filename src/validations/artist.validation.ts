import { z } from "zod";
import {
  arrayFromStringSchema,
  booleanSchema,
  genreIdsSchema,
  hexColorSchema,
  nullableObjectIdSchema,
  objectIdSchema,
  socialLinkSchema,
  tagsSchema,
} from "./common.validate";
import { is } from "zod/v4/locales";

// --- 1. CREATE ARTIST SCHEMA ---
export const createArtistSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, "Tên nghệ sĩ là bắt buộc").max(100),
    bio: z.string().trim().max(2000).optional(),

    // 🔥 New Fields
    nationality: z.string().trim().max(10).optional().default("VN"),
    aliases: tagsSchema.default([]).optional(), // ["MTP", "Sếp"]
    themeColor: hexColorSchema.default("#ffffff"),

    genreIds: genreIdsSchema.optional(),
    userId: nullableObjectIdSchema,
    isVerified: booleanSchema.optional().default(false),

    // Social Links (Flattened for FormData)
    facebook: socialLinkSchema,
    instagram: socialLinkSchema,
    twitter: socialLinkSchema,
    website: socialLinkSchema,
    spotify: socialLinkSchema, // Thêm Spotify link
    youtube: socialLinkSchema,
  }),
});

// --- 2. UPDATE ARTIST SCHEMA ---
export const updateArtistSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    bio: z.string().max(2000).optional(),

    // New Fields
    nationality: z.string().trim().max(10).optional(),
    aliases: tagsSchema.default([]).optional(),
    themeColor: hexColorSchema.optional(),
    // Logic thay đổi user quản lý
    userId: nullableObjectIdSchema,

    genreIds: genreIdsSchema.optional(),

    facebook: socialLinkSchema,
    instagram: socialLinkSchema,
    twitter: socialLinkSchema,
    website: socialLinkSchema,
    spotify: socialLinkSchema,
    youtube: socialLinkSchema,

    isVerified: booleanSchema.optional(),

    // Xử lý xóa ảnh trong gallery (Client gửi mảng URL ảnh muốn giữ lại)
    keptImages: arrayFromStringSchema.optional(),
  }),
});

// --- 3. GET ARTISTS SCHEMA (Filter) ---
export const getArtistsSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).default(12),
    keyword: z.string().trim().optional(),
    isActive: booleanSchema.optional(),
    genreId: objectIdSchema.optional(),
    nationality: z.string().trim().optional(), // Filter theo quốc gia
    isVerified: booleanSchema.optional(),

    // Sort nâng cao
    sort: z
      .enum(["popular", "newest", "name", "monthlyListeners"])
      .default("popular"),
  }),
});

export type CreateArtistInput = z.infer<typeof createArtistSchema>["body"];
export type UpdateArtistInput = z.infer<typeof updateArtistSchema>["body"];
export type ArtistFilterInput = z.infer<typeof getArtistsSchema>["query"];
