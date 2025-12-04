import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import SearchService from "../services/search.service";

export const search = catchAsync(async (req: Request, res: Response) => {
  const query = req.query.q as string;
  if (!query) return res.json({ success: true, data: {} });

  const result = await SearchService.searchAll(query);
  res.json({ success: true, data: result });
});
