import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../utils/catchAsync";
import sendResponse from "../utils/response";
import TrackService from "../services/track.service";
import { IUser } from "../models/User";

// 1. Create
export const uploadTrack = catchAsync(async (req: Request, res: Response) => {
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  // Truyền cả object user vào service để check role
  const track = await TrackService.createTrack(
    req.user as IUser,
    req.body,
    files
  );

  sendResponse(res, httpStatus.CREATED, "Upload thành công", track);
});

// 2. Update
export const updateTrack = catchAsync(async (req: Request, res: Response) => {
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };
  const coverFile = files?.["coverImage"]?.[0]; // Lấy ảnh nếu có

  const track = await TrackService.updateTrack(
    req.params.id,
    req.user as IUser,
    req.body,
    coverFile
  );

  sendResponse(res, httpStatus.OK, "Cập nhật thành công", track);
});

// 3. Delete
export const deleteTrack = catchAsync(async (req: Request, res: Response) => {
  await TrackService.deleteTrack(req.params.id, req.user as IUser);
  sendResponse(res, httpStatus.OK, "Đã xóa bài hát");
});

// 2. Get All
export const getTracks = catchAsync(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const keyword = req.query.q as string;
  const artistId = req.query.artistId as string;
  const genre = req.query.genre as string;

  const userId = req.user ? req.user._id.toString() : undefined;

  const result = await TrackService.getTracks(
    { page, limit, keyword, artistId, genre },
    userId
  );

  sendResponse(res, httpStatus.OK, "Success", result);
});

// 3. Get Detail
export const getTrackDetail = catchAsync(
  async (req: Request, res: Response) => {
    const userId = req.user ? req.user._id.toString() : undefined;
    const track = await TrackService.getTrackById(req.params.id, userId);

    sendResponse(res, httpStatus.OK, "Success", track);
  }
);
