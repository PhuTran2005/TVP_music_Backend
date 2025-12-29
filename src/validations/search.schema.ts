import { z } from "zod";

export const searchSchema = z.object({
  query: z.object({
    q: z.string().min(1),

    limit: z.preprocess((val) => {
      const n = Number(val);
      return Number.isNaN(n) ? 10 : n;
    }, z.number().int().min(1).max(50)),
  }),
});

export type SearchQueryInput = z.infer<typeof searchSchema>["query"];
