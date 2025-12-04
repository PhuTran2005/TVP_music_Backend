import User from "../models/User";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";

class UserService {
  /**
   * 1. LẤY THÔNG TIN CÔNG KHAI (Public Profile)
   * Dùng khi xem trang cá nhân của người khác
   */
  async getPublicProfile(userId: string) {
    const user = await User.findById(userId)
      .select("-password -refreshToken -verificationCode -email") // Ẩn thông tin nhạy cảm
      .populate("artistProfile"); // Nếu là artist thì lấy thêm thông tin artist

    if (!user) throw new ApiError(httpStatus.NOT_FOUND, "User not found");
    return user;
  }

  /**
   * 2. CẬP NHẬT PROFILE (Cá nhân)
   */
  async updateProfile(userId: string, data: any, file?: Express.Multer.File) {
    const { fullName, bio } = data;
    const updateData: any = {};

    if (fullName) updateData.fullName = fullName;
    if (bio) updateData.bio = bio;
    if (file) updateData.avatar = file.path; // URL từ Cloudinary

    const user = await User.findByIdAndUpdate(userId, updateData, {
      new: true,
      runValidators: true,
    });

    return user;
  }

  /**
   * 3. ĐỔI MẬT KHẨU
   */
  async changePassword(userId: string, data: any) {
    const { currentPassword, newPassword } = data;

    const user = await User.findById(userId).select("+password");
    if (!user) throw new ApiError(httpStatus.NOT_FOUND, "User not found");
    if (!user.password)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Tài khoản mạng xã hội không thể đổi mật khẩu"
      );

    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Mật khẩu hiện tại không đúng"
      );

    user.password = newPassword;
    await user.save();
    return true;
  }

  /**
   * 4. FOLLOW / UNFOLLOW USER
   */
  async followUser(currentUserId: string, targetUserId: string) {
    if (currentUserId === targetUserId) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Không thể tự follow chính mình"
      );
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser)
      throw new ApiError(httpStatus.NOT_FOUND, "User không tồn tại");

    const currentUser = await User.findById(currentUserId);

    // Check xem đã follow chưa
    const isFollowing = currentUser?.following.includes(targetUserId as any);

    if (isFollowing) {
      // UNFOLLOW
      await User.findByIdAndUpdate(currentUserId, {
        $pull: { following: targetUserId },
      });
      await User.findByIdAndUpdate(targetUserId, {
        $pull: { followers: currentUserId },
      });
      return { isFollowing: false };
    } else {
      // FOLLOW
      await User.findByIdAndUpdate(currentUserId, {
        $addToSet: { following: targetUserId },
      });
      await User.findByIdAndUpdate(targetUserId, {
        $addToSet: { followers: currentUserId },
      });
      return { isFollowing: true };
    }
  }

  /**
   * 5. [ADMIN] LẤY DANH SÁCH USER
   */
  async getUsers(page = 1, limit = 10, search = "") {
    const skip = (page - 1) * limit;
    const query: any = {};

    if (search) {
      query.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    const users = await User.find(query)
      .select("-password")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    const total = await User.countDocuments(query);

    return { users, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * 6. [ADMIN] KHÓA / MỞ KHÓA TÀI KHOẢN
   */
  async toggleBlockUser(userId: string) {
    const user = await User.findById(userId);
    if (!user) throw new ApiError(httpStatus.NOT_FOUND, "User not found");

    // Không cho phép khóa Admin
    if (user.role === "admin")
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Không thể khóa tài khoản Admin"
      );

    user.isActive = !user.isActive;
    await user.save();

    return user;
  }
}

export default new UserService();
