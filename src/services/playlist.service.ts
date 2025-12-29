import httpStatus from "http-status";
import Playlist from "../models/Playlist";
import Track from "../models/Track";
import { IUser } from "../models/User";
import ApiError from "../utils/ApiError";
import { generateSafeSlug } from "../utils/slug";
import { deleteFileFromCloud } from "../utils/cloudinary";
import {
  CreatePlaylistInput,
  UpdatePlaylistInput,
  PlaylistFilterInput,
} from "../validations/playlist.validation";
import { parseGenreIds, parseTags } from "../utils/helper";

class PlaylistService {
  /**
   * 1. CREATE PLAYLIST
   */
  async createPlaylist(
    currentUser: IUser,
    data: CreatePlaylistInput,
    file?: Express.Multer.File
  ) {
    // Chỉ Admin mới được tạo System/Radio/Mix
    const isSystemRequest = String(data.isSystem) === "true";
    if (isSystemRequest && currentUser.role !== "admin") {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Quyền hạn không đủ để tạo System Playlist"
      );
    }
    const collaborators = parseGenreIds(data.collaborators);
    const slug = await generateSafeSlug(Playlist, data.title);

    return await Playlist.create({
      ...data, // Gộp title, description, type, visibility, themeColor
      slug,
      user: currentUser._id,
      isSystem: isSystemRequest,
      coverImage: file ? file.path : "",

      // Init empty arrays/counters
      tracks: [],
      collaborators: collaborators,
      totalTracks: 0,
      totalDuration: 0,
      followersCount: 0,
      playCount: 0,
    });
  }

  /**
   * 2. UPDATE PLAYLIST
   */
  async updatePlaylist(
    id: string,
    currentUser: IUser,
    data: UpdatePlaylistInput,
    file?: Express.Multer.File
  ) {
    const playlist = await Playlist.findById(id);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");

    // Check quyền: Owner hoặc Admin (Collaborator KHÔNG được sửa Metadata playlist, chỉ được thêm bài)
    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isOwner && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa thông tin Playlist này"
      );
    }

    // Update Fields
    if (data.title) playlist.title = data.title;
    if (data.description) playlist.description = data.description;
    if (data.tags) playlist.tags = parseTags(data.tags);

    // New Fields
    if (data.type) playlist.type = data.type;
    if (data.visibility) playlist.visibility = data.visibility;
    if (data.themeColor) playlist.themeColor = data.themeColor;
    if (data.collaborators) {
      const collaborators = parseGenreIds(data.collaborators);
      playlist.collaborators = collaborators;
    }

    if (isAdmin && data.isSystem !== undefined) {
      playlist.isSystem = String(data.isSystem) === "true";
    }

    // Handle Image
    if (file) {
      if (playlist.coverImage)
        await deleteFileFromCloud(playlist.coverImage, "image").catch(
          console.error
        );
      playlist.coverImage = file.path;
    }

    await playlist.save();
    return playlist;
  }
  /**
   * 3. ADD TRACKS (Hỗ trợ Collaborators & Batch)
   */
  async addTracks(playlistId: string, trackIds: string[], currentUser: IUser) {
    console.log("Adding tracks to playlist:", playlistId, trackIds);
    const playlist = await Playlist.findById(playlistId).select(
      "user collaborators isSystem tracks"
    );
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found ddos jj");

    // 🔥 Check Permissions
    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isCollaborator = playlist.collaborators.some(
      (id) => id.toString() === currentUser._id.toString()
    );
    const canEdit =
      isOwner ||
      isCollaborator ||
      (playlist.isSystem && currentUser.role === "admin");

    if (!canEdit) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền thêm bài vào Playlist này"
      );
    }

    // 1. Fetch & Validate Tracks (Chỉ lấy bài Active/Ready)
    const validTracks = await Track.find({
      _id: { $in: trackIds },
      status: "ready", // Quan trọng: Không thêm bài lỗi/đang xử lý
    }).select("duration");

    if (validTracks.length === 0) {
      return { message: "Không tìm thấy bài hát hợp lệ để thêm", count: 0 };
    }

    // 2. Filter Duplicates (Application Level Check)
    // Lưu ý: Để tối ưu RAM cho playlist lớn, có thể dùng Aggregation check ở DB.
    // Nhưng với playlist < 1000 bài, Set ở App level là nhanh nhất.
    const existingIds = new Set(playlist.tracks.map((id) => id.toString()));
    const newTracks = validTracks.filter(
      (t) => !existingIds.has(t._id.toString())
    );

    if (newTracks.length === 0) {
      return { message: "Tất cả bài hát đã có trong playlist", count: 0 };
    }

    // 3. Calc Stats
    const addedDuration = newTracks.reduce(
      (sum, t) => sum + (t.duration || 0),
      0
    );
    const newTrackIds = newTracks.map((t) => t._id);

    // 4. Update DB (Atomic Update)
    await Playlist.updateOne(
      { _id: playlistId },
      {
        $push: { tracks: { $each: newTrackIds } },
        $inc: {
          totalTracks: newTracks.length,
          totalDuration: addedDuration,
        },
      }
    );

    return {
      message: `Đã thêm ${newTracks.length} bài hát`,
      count: newTracks.length,
      addedTrackIds: newTrackIds,
    };
  }

  /**
   * 4. REMOVE TRACKS (Batch Operation)
   */
  async removeTracks(
    playlistId: string,
    trackIds: string[],
    currentUser: IUser
  ) {
    const playlist = await Playlist.findById(playlistId).select(
      "user collaborators isSystem tracks"
    );
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");

    // 🔥 Check Permissions
    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isCollaborator = playlist.collaborators.some(
      (id) => id.toString() === currentUser._id.toString()
    );
    const canEdit =
      isOwner ||
      isCollaborator ||
      (playlist.isSystem && currentUser.role === "admin");

    if (!canEdit) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa bài khỏi Playlist này"
      );
    }

    // 1. Identify valid tracks to remove (Must exist in DB to get duration)
    // Chúng ta query DB track để lấy duration CHÍNH XÁC của bài bị xóa
    const tracksToRemove = await Track.find({
      _id: { $in: trackIds },
    }).select("duration");

    // 2. Cross-check with Playlist (Only remove what is actually there)
    const currentTrackIdsSet = new Set(
      playlist.tracks.map((id) => id.toString())
    );

    const validRemovals = tracksToRemove.filter((t) =>
      currentTrackIdsSet.has(t._id.toString())
    );

    if (validRemovals.length === 0) {
      return {
        message: "Không có bài hát nào để xóa (hoặc đã bị xóa trước đó)",
        removedCount: 0,
      };
    }

    // 3. Calc Stats to decrement
    const removedDuration = validRemovals.reduce(
      (sum, t) => sum + (t.duration || 0),
      0
    );
    const removedIds = validRemovals.map((t) => t._id);

    // 4. Update DB
    await Playlist.updateOne(
      { _id: playlistId },
      {
        $pull: { tracks: { $in: removedIds } },
        $inc: {
          totalTracks: -validRemovals.length,
          totalDuration: -removedDuration,
        },
      }
    );

    return {
      message: `Đã xóa ${validRemovals.length} bài hát`,
      removedCount: validRemovals.length,
      removedTrackIds: removedIds,
    };
  }
  /**
   * 6. GET LIST (Filter Nâng cao)
   */
  async getPlaylists(filter: PlaylistFilterInput, currentUser?: IUser) {
    const { page, limit, keyword, userId, isSystem, visibility, type, sort } =
      filter;

    const skip = (page - 1) * limit;
    const query: any = {};

    // 1. Basic Filters
    if (keyword) query.title = { $regex: keyword, $options: "i" };
    if (type) query.type = type;
    if (isSystem !== undefined) query.isSystem = isSystem;
    if (userId) query.user = userId; // Lọc theo user nếu có

    // 2. 🔥 Fix Logic Visibility (Clean & Robust)
    // Check quyền: Admin HOẶC (Đang lọc user cụ thể VÀ là chính chủ)
    const isOwner = userId && currentUser?._id.toString() === userId.toString();
    const isAdmin = currentUser?.role === "admin";
    const canViewAll = isAdmin || isOwner;

    if (canViewAll) {
      // === TRƯỜNG HỢP: CÓ QUYỀN (Admin/Owner) ===
      if (visibility) {
        // Nếu FE gửi visibility cụ thể (public/private/unlisted) -> Lọc theo yêu cầu
        query.visibility = visibility;
      }
      // Nếu FE KHÔNG gửi visibility -> query.visibility undefined -> Hiện tất cả (Public + Private + Unlisted)
    } else {
      // === TRƯỜNG HỢP: KHÔNG CÓ QUYỀN (Khách/Stranger) ===
      // Bắt buộc chỉ thấy Public, bất kể FE gửi lên cái gì
      query.visibility = "public";
    }

    // 3. Sort Options (Giữ nguyên)
    let sortOption: any = { createdAt: -1 };
    if (sort === "popular") sortOption = { playCount: -1 };
    if (sort === "followers") sortOption = { followersCount: -1 };
    if (sort === "name") sortOption = { title: 1 };

    // 4. Execute Query (Giữ nguyên)
    const [playlists, total] = await Promise.all([
      Playlist.find(query)
        .populate("user", "fullName avatar")
        .select("-tracks -collaborators") // Tối ưu performance
        .skip(skip)
        .limit(limit)
        .sort(sortOption)
        .lean(),
      Playlist.countDocuments(query),
    ]);

    return {
      data: playlists,
      meta: {
        totalItems: total,
        page: Number(page),
        pageSize: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }
  /**
   * 7. DELETE PLAYLIST
   */
  async deletePlaylist(id: string, currentUser: IUser) {
    const playlist = await Playlist.findById(id);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");

    // 🔥 Check Quyền: Chỉ Owner hoặc Admin (Collaborator KHÔNG ĐƯỢC XÓA)
    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isOwner && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa Playlist này"
      );
    }

    // Nếu là System Playlist, chỉ Admin được xóa
    if (playlist.isSystem && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Chỉ Admin mới được xóa Playlist hệ thống"
      );
    }

    // 1. Dọn dẹp ảnh trên Cloud (Nếu không phải ảnh mặc định)
    if (playlist.coverImage && !playlist.coverImage.includes("default")) {
      await deleteFileFromCloud(playlist.coverImage, "image").catch((err) =>
        console.error("⚠️ Failed to delete playlist cover:", err)
      );
    }

    // 2. Xóa Playlist
    await playlist.deleteOne();

    return { message: "Xóa playlist thành công", _id: id };
  }
  /**
   * 5. GET PLAYLIST DETAIL (Slug or ID)
   */
  async getPlaylistDetail(
    slugOrId: string,
    currentUser?: IUser // Optional: Guest có thể xem Public/Unlisted
  ) {
    // 1. Xác định query theo ID hay Slug
    // Regex check ObjectId của MongoDB
    const isId = /^[0-9a-fA-F]{24}$/.test(slugOrId);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    // 2. Query DB với Populate lồng nhau (Nested Populate)
    const playlist = await Playlist.findOne(query)
      .populate("user", "fullName avatar") // Lấy thông tin người tạo
      .populate("collaborators", "fullName avatar") // Lấy thông tin cộng tác viên
      .populate({
        path: "tracks",
        // 🔥 Quan trọng: Chỉ lấy bài hát đang Sẵn sàng (Ready) và chưa bị xóa
        match: { status: "ready", isDeleted: false },
        // 🔥 Optimize: Chỉ lấy các trường cần hiển thị trên UI Player
        select: "title slug duration coverImage trackUrl artist album",
        populate: {
          path: "artist",
          select: "name slug", // Chỉ lấy tên ca sĩ
        },
      });

    if (!playlist) {
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");
    }

    // 3. CHECK QUYỀN RIÊNG TƯ (Visibility Logic)

    // Case A: Public hoặc Unlisted -> Ai cũng xem được (kể cả Guest)
    if (
      playlist.visibility === "public" ||
      playlist.visibility === "unlisted"
    ) {
      return playlist;
    }

    // Case B: Private -> Phải check quyền truy cập
    if (playlist.visibility === "private") {
      // Nếu là Guest (chưa login) -> Chặn luôn
      if (!currentUser) {
        throw new ApiError(
          httpStatus.UNAUTHORIZED,
          "Vui lòng đăng nhập để xem Playlist này"
        );
      }

      const userId = currentUser._id.toString();
      const isOwner = playlist.user._id.toString() === userId;
      // Check xem có nằm trong list Collaborators không (danh sách ID)
      const isCollaborator = playlist.collaborators.some(
        (c: any) => c._id.toString() === userId
      );
      const isAdmin = currentUser.role === "admin";

      if (isOwner || isCollaborator || isAdmin) {
        return playlist;
      }

      // Nếu login rồi nhưng không liên quan -> Chặn
      throw new ApiError(httpStatus.FORBIDDEN, "Đây là Playlist riêng tư");
    }

    return playlist;
  }
}

export default new PlaylistService();
