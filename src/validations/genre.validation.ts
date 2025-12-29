import { z } from "zod";
import {
  booleanSchema,
  hexColorSchema,
  objectIdSchema,
} from "./common.validate";

// 1. CREATE GENRE
export const createGenreSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(50),
    description: z.string().trim().max(500).optional(),

    // 🔥 New Fields
    parentId: objectIdSchema.optional().nullable(), // Có thể null nếu là Root
    color: hexColorSchema.optional().default("#6366f1"),
    gradient: z.string().optional(), // CSS Gradient string

    priority: z.coerce.number().default(0), // Coerce để ép kiểu string "10" -> number 10
    isTrending: booleanSchema.default(false),
  }),
});

// 2. UPDATE GENRE
export const updateGenreSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    name: z.string().trim().min(2).max(50).optional(),
    description: z.string().trim().max(500).optional(),

    // 🔥 New Fields Update
    // backend/src/validations/genre.validation.ts
    parentId: z
      .string()
      .optional()
      .transform((val) => (val === "" || val === "null" ? null : val)) // 🔥 Ép kiểu về null
      .nullable(),
    color: hexColorSchema.optional(),
    gradient: z.string().optional(),

    priority: z.coerce.number().optional(),
    isTrending: booleanSchema.optional(),
    isActive: booleanSchema.optional(),
  }),
});

// 3. GET LIST (Filter nâng cao)
export const getGenresSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.union([z.coerce.number().min(1), z.literal("all")]).default(20),

    keyword: z.string().trim().optional(),
    status: z.enum(["active", "inactive"]).optional(),

    // 🔥 New Filters
    parentId: z.union([objectIdSchema, z.literal("root")]).optional(), // "root" để lấy cấp cha
    isTrending: booleanSchema.optional(),

    // Sort thêm priority
    sort: z
      .enum(["popular", "priority", "newest", "oldest", "name"])
      .default("priority"),
  }),
});

export type CreateGenreInput = z.infer<typeof createGenreSchema>["body"];
export type UpdateGenreInput = z.infer<typeof updateGenreSchema>["body"];
export type GenreFilterInput = z.infer<typeof getGenresSchema>["query"];
