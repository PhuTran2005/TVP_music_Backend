import { z } from "zod";

export const getAnalyticsSchema = z.object({
  query: z.object({
    range: z.enum(["7d", "30d", "90d"]).default("7d"),
  }),
});

// Type inference để dùng trong Controller/Service nếu cần
export type GetAnalyticsQuery = z.infer<typeof getAnalyticsSchema>["query"];
