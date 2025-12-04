import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import AlbumService from "../services/album.service";
import { IUser } from "../models/User";

export const createAlbum = catchAsync(async (req: Request, res: Response) => {
  const album = await AlbumService.createAlbum(
    req.user as IUser,
    req.body,
    req.file
  );
  res.status(201).json({
    success: true,
    message: "Tạo Album thành công",
    data: album,
  });
});

export const getAlbums = catchAsync(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const keyword = req.query.q as string;
  const artistId = req.query.artistId as string;
  const year = req.query.year ? parseInt(req.query.year as string) : undefined;

  const result = await AlbumService.getAlbums({
    page,
    limit,
    keyword,
    artistId,
    year,
  });
  res.json({ success: true, data: result });
});

export const getAlbumDetail = catchAsync(
  async (req: Request, res: Response) => {
    const album = await AlbumService.getAlbumDetail(req.params.id);
    res.json({ success: true, data: album });
  }
);

export const updateAlbum = catchAsync(async (req: Request, res: Response) => {
  const album = await AlbumService.updateAlbum(
    req.params.id,
    req.user as IUser,
    req.body,
    req.file
  );
  res.json({ success: true, message: "Cập nhật thành công", data: album });
});

export const deleteAlbum = catchAsync(async (req: Request, res: Response) => {
  await AlbumService.deleteAlbum(req.params.id, req.user as IUser);
  res.json({ success: true, message: "Đã xóa Album" });
});
