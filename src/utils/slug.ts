import slugify from "slugify";
import { Model } from "mongoose";

/**
 * Tạo slug cơ bản từ chuỗi
 * VD: "Sơn Tùng M-TP" -> "son-tung-m-tp"
 */
export const stringToSlug = (str: string): string => {
  return slugify(str, {
    lower: true, // Chuyển thành chữ thường
    locale: "vi", // Hỗ trợ tiếng Việt chuẩn
    strict: true, // Loại bỏ ký tự đặc biệt (chỉ giữ lại a-z, 0-9, -)
    trim: true, // Cắt khoảng trắng đầu cuối
  });
};

/**
 * Tạo Slug Duy Nhất (Check DB để không trùng)
 * @param model Model Mongoose (User, Track, Album...)
 * @param fieldName Tên trường muốn tạo slug từ đó (VD: 'fullName', 'title')
 * @param fieldValue Giá trị gốc (VD: "Trần Văn Phú")
 * @returns Slug duy nhất (VD: "tran-van-phu" hoặc "tran-van-phu-1")
 */
export const generateUniqueSlug = async (
  model: Model<any>,
  fieldValue: string,
  slugField: string = "slug" // Tên trường lưu slug trong DB
): Promise<string> => {
  // 1. Tạo slug gốc
  const originalSlug = stringToSlug(fieldValue);
  let uniqueSlug = originalSlug;
  let counter = 1;

  // 2. Vòng lặp kiểm tra trùng
  // Tìm xem trong DB đã có thằng nào có slug này chưa?
  while (await model.findOne({ [slugField]: uniqueSlug })) {
    // Nếu trùng -> Thêm số vào đuôi
    uniqueSlug = `${originalSlug}-${counter}`;
    counter++;
  }

  return uniqueSlug;
};

/**
 * Tạo Slug kèm Short ID (Đảm bảo 100% không trùng)
 * @param model Model Mongoose để check
 * @param fieldValue Giá trị gốc (VD: Title bài hát)
 */
export const generateSafeSlug = async (
  model: Model<any>,
  fieldValue: string
): Promise<string> => {
  const baseSlug = stringToSlug(fieldValue);
  let uniqueSlug = "";
  let isDuplicate = true;

  // Vòng lặp check trùng
  while (isDuplicate) {
    // 1. Tạo ngẫu nhiên 6 ký tự
    const shortId = Math.random().toString(36).substring(2, 8);
    uniqueSlug = `${baseSlug}-${shortId}`;

    // 2. Hỏi Database xem có ai dùng chưa
    const existing = await model.exists({ slug: uniqueSlug }); // Dùng .exists() nhanh hơn .findOne()

    // 3. Nếu không tìm thấy -> Thoát vòng lặp
    if (!existing) {
      isDuplicate = false;
    }
    // Nếu tìm thấy (trùng) -> Vòng lặp chạy lại, random số mới
  }

  return uniqueSlug;
};
