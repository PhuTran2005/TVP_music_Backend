import { Request, Response } from "express";
import httpStatus from "http-status";
import catchAsync from "../utils/catchAsync";
import trackService from "../services/track.service";
import { IUser } from "../models/User";
import {
  CreateTrackInput,
  UpdateTrackInput,
  TrackFilterInput,
} from "../validations/track.validation";

// 1. UPLOAD TRACK
export const uploadTrack = catchAsync(async (req: Request, res: Response) => {
  // Cast Type Multer Files
  // Lưu ý: TrackService sẽ tự cast sang MulterS3File để lấy .location
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  // Cast Type Body từ Zod Schema (An toàn tuyệt đối nhờ middleware validate)
  const body = req.body as CreateTrackInput;

  const track = await trackService.createTrack(req.user as IUser, body, files);

  res.status(httpStatus.CREATED).json({
    success: true,
    message: "Upload bài hát thành công, đang xử lý (Transcoding)...",
    data: track,
  });
});

// 2. UPDATE TRACK
export const updateTrack = catchAsync(async (req: Request, res: Response) => {
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };
  const body = req.body as UpdateTrackInput;

  const track = await trackService.updateTrack(
    req.params.id,
    req.user as IUser,
    body,
    files
  );

  res.status(httpStatus.OK).json({
    success: true,
    message: "Cập nhật bài hát thành công",
    data: track,
  });
});

// 3. DELETE TRACK
export const deleteTrack = catchAsync(async (req: Request, res: Response) => {
  await trackService.deleteTrack(req.params.id, req.user as IUser);

  res.status(httpStatus.OK).json({
    success: true,
    message: "Đã xóa bài hát và dọn dẹp file trên hệ thống",
  });
});

// 4. GET LIST (Filter & Search)
export const getTracks = catchAsync(async (req: Request, res: Response) => {
  const filters = req.query as unknown as TrackFilterInput;
  const currentUser = req.user ? (req.user as IUser) : undefined;

  const result = await trackService.getTracks(filters, currentUser);

  res.status(httpStatus.OK).json({
    success: true,
    data: result,
  });
});

// 5. GET DETAIL
export const getTrackDetail = catchAsync(
  async (req: Request, res: Response) => {
    const userId = req.user ? (req.user as IUser)._id.toString() : undefined;
    const track = await trackService.getTrackById(req.params.id, userId);

    res.status(httpStatus.OK).json({
      success: true,
      data: track,
    });
  }
);
