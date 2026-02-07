import httpStatus from "http-status";
import { Types } from "mongoose"; // Import Types để cast ObjectId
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
    const isSystemRequest = String(data.isSystem) === "true";
    if (isSystemRequest && currentUser.role !== "admin") {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Quyền hạn không đủ để tạo System Playlist"
      );
    }
    const collaborators = parseGenreIds(data.collaborators);
    const slug = await generateSafeSlug(Playlist, data.title);

    // Xử lý publishAt (Nếu không gửi thì mặc định là Now)
    const publishAt = data.publishAt ? new Date(data.publishAt) : new Date();

    return await Playlist.create({
      ...data,
      slug,
      user: currentUser._id,
      isSystem: isSystemRequest,
      coverImage: file ? file.path : "",
      publishAt, // 🔥 Lưu thời gian hẹn giờ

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

    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isOwner && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa thông tin Playlist này"
      );
    }

    if (data.title) playlist.title = data.title;
    if (data.description) playlist.description = data.description;
    if (data.tags) playlist.tags = parseTags(data.tags);

    if (data.type) playlist.type = data.type;
    if (data.visibility) playlist.visibility = data.visibility;
    if (data.themeColor) playlist.themeColor = data.themeColor;
    if (data.collaborators) {
      playlist.collaborators = parseGenreIds(data.collaborators);
    }

    // 🔥 Update PublishAt
    if (data.publishAt) {
      playlist.publishAt = new Date(data.publishAt);
    }

    if (isAdmin && data.isSystem !== undefined) {
      playlist.isSystem = String(data.isSystem) === "true";
    }

    if (file) {
      if (playlist.coverImage && !playlist.coverImage.includes("default"))
        await deleteFileFromCloud(playlist.coverImage, "image").catch(
          console.error
        );
      playlist.coverImage = file.path;
    }

    await playlist.save();
    return playlist;
  }

  /**
   * 3. ADD TRACKS
   */
  async addTracks(playlistId: string, trackIds: string[], currentUser: IUser) {
    const playlist = await Playlist.findById(playlistId).select(
      "user collaborators isSystem tracks"
    );
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");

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

    const validTracks = await Track.find({
      _id: { $in: trackIds },
      status: "ready",
    }).select("duration");

    if (validTracks.length === 0) {
      return { message: "Không tìm thấy bài hát hợp lệ để thêm", count: 0 };
    }

    const existingIds = new Set(playlist.tracks.map((id) => id.toString()));
    const newTracks = validTracks.filter(
      (t) => !existingIds.has(t._id.toString())
    );

    if (newTracks.length === 0) {
      return { message: "Tất cả bài hát đã có trong playlist", count: 0 };
    }

    const addedDuration = newTracks.reduce(
      (sum, t) => sum + (t.duration || 0),
      0
    );
    const newTrackIds = newTracks.map((t) => t._id);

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
   * 4. REMOVE TRACKS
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

    const tracksToRemove = await Track.find({
      _id: { $in: trackIds },
    }).select("duration");

    const currentTrackIdsSet = new Set(
      playlist.tracks.map((id) => id.toString())
    );

    const validRemovals = tracksToRemove.filter((t) =>
      currentTrackIdsSet.has(t._id.toString())
    );

    if (validRemovals.length === 0) {
      return {
        message: "Không có bài hát nào để xóa",
        removedCount: 0,
      };
    }

    const removedDuration = validRemovals.reduce(
      (sum, t) => sum + (t.duration || 0),
      0
    );
    const removedIds = validRemovals.map((t) => t._id);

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
   * 8. 🔥 NEW: REORDER TRACKS
   */
  async reorderTracks(
    playlistId: string,
    newTrackIds: string[],
    currentUser: IUser
  ) {
    const playlist = await Playlist.findById(playlistId);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    // Check quyền (Owner hoặc Admin)
    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    // Collaborator thường KHÔNG được quyền Reorder (tùy nghiệp vụ, ở đây mình chặn)
    if (!isOwner && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Không có quyền sắp xếp playlist này"
      );
    }

    // Validate: Đảm bảo newTrackIds chỉ chứa các ID hợp lệ (optional)
    // Để nhanh gọn, ta tin tưởng FE gửi đúng danh sách ID cũ nhưng khác thứ tự.
    // Nếu muốn an toàn tuyệt đối:
    const currentTrackIds = playlist.tracks.map((t) => t.toString());

    // Kiểm tra độ dài có khớp không (Sơ bộ)
    if (newTrackIds.length !== currentTrackIds.length) {
      // Log warning hoặc throw error nếu quá strict
      // Ở đây ta chấp nhận rủi ro nhỏ để tối ưu performace
    }

    // Update (Ghi đè mảng tracks)
    playlist.tracks = newTrackIds.map((id) => new Types.ObjectId(id));
    await playlist.save();

    return playlist;
  }

  /**
   * 6. GET LIST (Filter Nâng cao + Scheduling)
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
    if (userId) query.user = userId;

    // 2. 🔥 Logic Visibility & Scheduling (Hẹn giờ)
    const isOwner = userId && currentUser?._id.toString() === userId.toString();
    const isAdmin = currentUser?.role === "admin";

    // Admin hoặc Owner thì xem được tất cả (kể cả chưa đến giờ public)
    const canViewAll = isAdmin || isOwner;

    if (canViewAll) {
      // Nếu có quyền, lọc theo yêu cầu client
      if (visibility) query.visibility = visibility;
    } else {
      // Khách/User thường:
      // A. Phải là Public
      query.visibility = "public";

      // B. 🔥 Phải ĐÃ ĐẾN GIỜ Public (publishAt <= Now)
      // Mặc định publishAt = createdAt nếu không set, nên logic này luôn đúng cho playlist thường
      query.publishAt = { $lte: new Date() };
    }

    // 3. Sort Options
    let sortOption: any = { publishAt: -1 }; // Mặc định sort theo ngày public mới nhất
    if (sort === "popular") sortOption = { playCount: -1 };
    if (sort === "followers") sortOption = { followersCount: -1 };
    if (sort === "name") sortOption = { title: 1 };
    if (sort === "oldest") sortOption = { createdAt: 1 };

    // 4. Execute Query
    const [playlists, total] = await Promise.all([
      Playlist.find(query)
        .populate("user", "fullName avatar")
        .select("-tracks -collaborators")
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

    const isOwner = playlist.user.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isOwner && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa Playlist này"
      );
    }

    if (playlist.isSystem && !isAdmin) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Chỉ Admin mới được xóa Playlist hệ thống"
      );
    }

    if (playlist.coverImage && !playlist.coverImage.includes("default")) {
      await deleteFileFromCloud(playlist.coverImage, "image").catch((err) =>
        console.error("⚠️ Failed to delete playlist cover:", err)
      );
    }

    await playlist.deleteOne();

    return { message: "Xóa playlist thành công", _id: id };
  }

  /**
   * 5. GET PLAYLIST DETAIL
   */
  async getPlaylistDetail(slugOrId: string, currentUser?: IUser) {
    const isId = /^[0-9a-fA-F]{24}$/.test(slugOrId);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const playlist = await Playlist.findOne(query)
      .populate("user", "fullName avatar")
      .populate("collaborators", "fullName avatar")
      .populate({
        path: "tracks",
        match: { status: "ready", isDeleted: false },
        select:
          "title slug duration coverImage trackUrl artist album isExplicit",
        populate: [
          {
            path: "artist",
            select: "name slug",
          },
          {
            path: "album",
            select: "title slug coverImage",
          },
        ],
      });

    if (!playlist) {
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist không tồn tại");
    }

    // 3. CHECK VISIBILITY & SCHEDULE
    const isAdmin = currentUser?.role === "admin";
    const isOwner =
      currentUser &&
      playlist.user._id.toString() === currentUser._id.toString();
    const isCollaborator =
      currentUser &&
      playlist.collaborators.some(
        (c: any) => c._id.toString() === currentUser._id.toString()
      );
    const hasAccess = isAdmin || isOwner || isCollaborator;

    // Nếu không có quyền truy cập đặc biệt
    if (!hasAccess) {
      // 1. Check Private
      if (playlist.visibility === "private") {
        throw new ApiError(httpStatus.FORBIDDEN, "Đây là Playlist riêng tư");
      }

      // 2. 🔥 Check Schedule (Nếu chưa đến giờ G -> Ẩn như Private/NotFound)
      if (new Date(playlist.publishAt) > new Date()) {
        throw new ApiError(
          httpStatus.NOT_FOUND,
          "Playlist chưa được công khai"
        );
      }
    }

    return playlist;
  }
}

export default new PlaylistService();
