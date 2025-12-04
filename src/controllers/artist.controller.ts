import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import ArtistService from "../services/artist.service";
import { IUser } from "../models/User";

// Public: Lấy danh sách
export const getArtists = catchAsync(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const keyword = req.query.q as string;
  const genre = req.query.genre as string;

  const result = await ArtistService.getArtists({
    page,
    limit,
    keyword,
    genre,
  });
  res.json({ success: true, data: result });
});

// Public: Lấy chi tiết (kèm trạng thái follow)
export const getArtistDetail = catchAsync(
  async (req: Request, res: Response) => {
    const currentUserId = req.user ? req.user._id.toString() : undefined;
    const artist = await ArtistService.getArtistDetail(
      req.params.id,
      currentUserId
    );

    res.json({ success: true, data: artist });
  }
);

// Protected: Artist tự sửa profile mình
export const updateMyArtistProfile = catchAsync(
  async (req: Request, res: Response) => {
    const files = req.files as { [fieldname: string]: Express.Multer.File[] };

    // Parsing mảng từ form-data (vì form-data gửi mảng dưới dạng string)
    if (req.body.genres && typeof req.body.genres === "string") {
      req.body.genres = JSON.parse(req.body.genres);
    }
    if (req.body.socialLinks && typeof req.body.socialLinks === "string") {
      req.body.socialLinks = JSON.parse(req.body.socialLinks);
    }

    const artist = await ArtistService.updateArtistProfile(
      req.user!._id.toString(),
      req.body,
      files
    );

    res.json({ success: true, message: "Cập nhật thành công", data: artist });
  }
);

// Protected: Lấy info artist của chính mình
export const getMeArtist = catchAsync(async (req: Request, res: Response) => {
  const artist = await ArtistService.getMyArtistProfile(
    req.user!._id.toString()
  );
  res.json({ success: true, data: artist });
});
