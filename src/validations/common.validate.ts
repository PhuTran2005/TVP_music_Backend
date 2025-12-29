import z from "zod";
import { tr } from "zod/v4/locales";
import { parseGenreIds, parseTags } from "../utils/helper";
import { Types } from "mongoose";

export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, "ID không hợp lệ");

// Helper: Xử lý Boolean từ FormData ("true" -> true)
export const booleanSchema = z.preprocess((val) => {
  if (typeof val === "string") return val === "true";
  return Boolean(val);
}, z.boolean().default(true));
export const nullableObjectIdSchema = z.preprocess(
  (val) => {
    if (val === "" || val === "null" || val === undefined) return null;
    return val;
  },
  z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/, "ID không hợp lệ")
    .nullable()
    .optional()
);
export const arrayFromStringSchema = z.preprocess((val) => {
  if (val === "" || val === undefined || val === "null") return [];

  // 1. Nếu đã là mảng thật (ví dụ body parser tự xử lý) -> OK
  if (Array.isArray(val)) return val;

  // 2. 🔥 QUAN TRỌNG: Nếu là String JSON '["id1", "id2"]' -> Parse nó ra
  if (typeof val === "string" && val.trim().startsWith("[")) {
    try {
      return JSON.parse(val);
    } catch (e) {
      return []; // JSON lỗi thì trả về rỗng
    }
  }

  // 3. Trường hợp còn lại: String đơn "id1" -> Đóng gói vào mảng
  return [val];
}, z.array(z.unknown()));
// Helper: Xử lý Mảng ID (Tracks) từ FormData
export const trackIdsSchema = z.preprocess((val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  return [val];
}, z.array(objectIdSchema).max(100, "Chỉ được thêm tối đa 100 bài hát một lần"));

export const socialLinkSchema = z
  .union([
    z.string().trim().url("Link không đúng định dạng URL"),
    z.literal(""), // Cho phép gửi "" để xóa link
  ])
  .optional();

export const hexColorSchema = z
  .string()
  .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, "Mã màu Hex không hợp lệ");

// 🔥 Helper: Biến mọi giá trị "rỗng" thành undefined
// Tác dụng: Giúp .optional() của Zod hoạt động đúng logic
export const emptyToUndefined = (val: unknown) => {
  if (val === "" || val === "null" || val === "undefined" || val === null) {
    return undefined;
  }
  return val;
};

// Wrapper chuẩn cho ObjectId (Có sẵn preprocess)
// Dùng cái này thì không cần gọi z.preprocess thủ công ở schema nữa
export const optionalObjectIdSchema = z.preprocess(
  emptyToUndefined,
  objectIdSchema.optional()
);
export const tagsSchema = z.preprocess(
  (val) => parseTags(val), // 🔥 Bước 1: Gọi hàm parseTags
  z.array(z.string()) // 🔥 Bước 2: Validate kết quả phải là mảng string
);

export const collaboratorsSchema = z.preprocess(
  (val) => parseGenreIds(val),
  z.array(z.instanceof(Types.ObjectId))
);
// B. Genres Schema: Input tạp nham -> Output: ObjectId[]
// Lưu ý: Vì hàm parseGenreIds trả về Types.ObjectId[], nên Zod phải validate kiểu custom này
export const genreIdsSchema = z.preprocess(
  (val) => parseGenreIds(val), // 🔥 Bước 1: Gọi hàm parseGenreIds
  z.array(z.instanceof(Types.ObjectId)) // 🔥 Bước 2: Validate kết quả là mảng ObjectId
);
