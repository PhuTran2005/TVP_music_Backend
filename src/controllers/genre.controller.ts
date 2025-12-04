import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import GenreService from "../services/genre.service";

export const getGenres = catchAsync(async (req: Request, res: Response) => {
  const genres = await GenreService.getAllGenres();
  res.json({ success: true, data: genres });
});

export const createGenre = catchAsync(async (req: Request, res: Response) => {
  const genre = await GenreService.createGenre(req.body, req.file);
  res
    .status(201)
    .json({ success: true, message: "Tạo thể loại thành công", data: genre });
});

export const updateGenre = catchAsync(async (req: Request, res: Response) => {
  const genre = await GenreService.updateGenre(
    req.params.id,
    req.body,
    req.file
  );
  res.json({ success: true, message: "Cập nhật thành công", data: genre });
});

export const deleteGenre = catchAsync(async (req: Request, res: Response) => {
  await GenreService.deleteGenre(req.params.id);
  res.json({ success: true, message: "Xóa thành công" });
});
