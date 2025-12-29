import { z } from "zod";

// --- HELPERS ---
const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "ID không hợp lệ");

// --- 1. TOGGLE FOLLOW SCHEMA (Follow/Unfollow) ---
// API: POST /follows
// Body: { followingId: "..." }
export const toggleFollowSchema = z.object({
  body: z.object({
    // ID của người/nghệ sĩ bạn muốn follow
    followingId: objectIdSchema,
  }),
});

// --- 2. CHECK FOLLOW STATUS SCHEMA ---
// API: GET /follows/check/:followingId
// Để frontend check xem nút Follow nên hiện màu xanh hay xám
export const checkFollowSchema = z.object({
  params: z.object({
    followingId: objectIdSchema,
  }),
});

// --- 3. GET FOLLOW LIST SCHEMA ---
// API: GET /follows/followers (Ai follow tôi) HOẶC GET /follows/following (Tôi follow ai)
export const getFollowListSchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),

    // Optional: Xem danh sách follow của người khác (nếu profile công khai)
    // Nếu không gửi userId thì mặc định lấy của chính mình (req.user)
    userId: objectIdSchema.optional(),
  }),
});

// --- TYPES ---
export type ToggleFollowInput = z.infer<typeof toggleFollowSchema>["body"];
export type GetFollowListInput = z.infer<typeof getFollowListSchema>["query"];
