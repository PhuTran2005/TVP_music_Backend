import { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import UserService from "../services/user.service";

// Public: Xem profile người khác
export const getPublicProfile = catchAsync(
  async (req: Request, res: Response) => {
    const user = await UserService.getPublicProfile(req.params.id);
    res.json({ success: true, data: user });
  }
);

// Private: Update Profile
export const updateProfile = catchAsync(async (req: Request, res: Response) => {
  const user = await UserService.updateProfile(
    req.user!._id.toString(),
    req.body,
    req.file
  );
  res.json({ success: true, message: "Cập nhật thành công", data: user });
});

// Private: Change Password
export const changePassword = catchAsync(
  async (req: Request, res: Response) => {
    await UserService.changePassword(req.user!._id.toString(), req.body);
    res.json({ success: true, message: "Đổi mật khẩu thành công" });
  }
);

// Private: Follow/Unfollow
export const followUser = catchAsync(async (req: Request, res: Response) => {
  const result = await UserService.followUser(
    req.user!._id.toString(),
    req.params.id
  );
  res.json({
    success: true,
    message: result.isFollowing ? "Đã theo dõi" : "Đã hủy theo dõi",
    data: result,
  });
});

// Admin: Get Users
export const getUsers = catchAsync(async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;
  const search = (req.query.search as string) || "";

  const result = await UserService.getUsers(page, limit, search);
  res.json({ success: true, data: result });
});

// Admin: Block User
export const toggleBlock = catchAsync(async (req: Request, res: Response) => {
  const user = await UserService.toggleBlockUser(req.params.id);
  res.json({
    success: true,
    message: user.isActive ? "Đã mở khóa tài khoản" : "Đã khóa tài khoản",
    data: user,
  });
});
