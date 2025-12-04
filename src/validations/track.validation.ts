import { z } from "zod";

// 1. Schema cho API Upload (POST)
export const createTrackSchema = z.object({
  body: z.object({
    // THAY ĐỔI: Bỏ object config bên trong z.string(), dùng .min() để báo lỗi
    title: z
      .string()
      .trim() // Cắt khoảng trắng
      .min(1, "Tiêu đề là bắt buộc") // Nếu rỗng sẽ báo lỗi này
      .max(100, "Tiêu đề quá dài"),

    artistId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Artist ID không hợp lệ"), // Kiểm tra ID Mongo

    // Các trường tùy chọn
    albumId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Album ID lỗi")
      .optional(),

    genre: z.string().optional(),
  }),
});

// 2. Schema cho API Lấy danh sách (GET)
export const getTracksSchema = z.object({
  query: z.object({
    // Dùng z.coerce để ép kiểu từ string sang number
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(10),
    keyword: z.string().optional(),
    artistId: z.string().optional(),
  }),
});

// 3. Export Type (để dùng trong Service/Controller nếu cần)
export type CreateTrackInput = z.infer<typeof createTrackSchema>["body"];
export type GetTracksQuery = z.infer<typeof getTracksSchema>["query"];
