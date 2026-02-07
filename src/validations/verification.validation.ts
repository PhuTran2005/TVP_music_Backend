import { z } from "zod";
import { objectIdSchema } from "./common.validate";

// User gửi yêu cầu
export const submitVerificationSchema = z.object({
  body: z.object({
    artistName: z.string().min(1, "Tên nghệ danh bắt buộc"),
    artistId: objectIdSchema.optional(), // Nếu claim artist cũ
    realName: z.string().min(1),
    socialLinks: z.array(z.string().url()).min(1, "Cần ít nhất 1 link MXH"),
    emailWork: z.string().email(),
    // idCardImages sẽ xử lý qua Multer (upload file)
  }),
});

// Admin duyệt/từ chối
export const reviewVerificationSchema = z.object({
  params: z.object({ id: objectIdSchema }), // ID của Request
  body: z
    .object({
      status: z.enum(["approved", "rejected"]),
      rejectReason: z.string().optional(), // Bắt buộc nếu rejected
    })
    .refine(
      (data) => {
        if (data.status === "rejected" && !data.rejectReason) return false;
        return true;
      },
      { message: "Vui lòng nhập lý do từ chối", path: ["rejectReason"] }
    ),
});
