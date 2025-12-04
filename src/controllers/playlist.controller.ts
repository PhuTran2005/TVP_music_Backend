import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import PlaylistService from "../services/playlist.service";
import { IUser } from "../models/User";

// 1. Create
export const createPlaylist = catchAsync(
  async (req: Request, res: Response) => {
    const playlist = await PlaylistService.createPlaylist(
      req.user!._id.toString(),
      req.body,
      req.file
    );
    res.status(201).json({ success: true, data: playlist });
  }
);

// 2. Get My Playlists
export const getMyPlaylists = catchAsync(
  async (req: Request, res: Response) => {
    const playlists = await PlaylistService.getMyPlaylists(
      req.user!._id.toString()
    );
    res.json({ success: true, data: playlists });
  }
);

// 3. Get Detail
export const getPlaylistDetail = catchAsync(
  async (req: Request, res: Response) => {
    const userId = req.user ? req.user._id.toString() : undefined;
    const playlist = await PlaylistService.getPlaylistDetail(
      req.params.id,
      userId
    );
    res.json({ success: true, data: playlist });
  }
);

// 4. Add Track
export const addTrack = catchAsync(async (req: Request, res: Response) => {
  await PlaylistService.addTrack(
    req.params.id,
    req.body.trackId,
    req.user!._id.toString()
  );
  res.json({ success: true, message: "Đã thêm vào playlist" });
});

// 5. Remove Track
export const removeTrack = catchAsync(async (req: Request, res: Response) => {
  await PlaylistService.removeTrack(
    req.params.id,
    req.params.trackId,
    req.user!._id.toString()
  );
  res.json({ success: true, message: "Đã xóa khỏi playlist" });
});

// 6. Update
export const updatePlaylist = catchAsync(
  async (req: Request, res: Response) => {
    const playlist = await PlaylistService.updatePlaylist(
      req.params.id,
      req.user!._id.toString(),
      req.body,
      req.file
    );
    res.json({ success: true, message: "Cập nhật thành công", data: playlist });
  }
);

// 7. Delete
export const deletePlaylist = catchAsync(
  async (req: Request, res: Response) => {
    await PlaylistService.deletePlaylist(
      req.params.id,
      req.user!._id.toString()
    );
    res.json({ success: true, message: "Đã xóa playlist" });
  }
);
