import Track from "../models/Track";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug } from "../utils/slug";
import { CreatePlaylistDTO, UpdatePlaylistDTO } from "../dtos/playlist.dto";
import Playlist from "../models/Playlist";

class PlaylistService {
  /**
   * 1. TẠO PLAYLIST
   */
  async createPlaylist(
    userId: string,
    data: CreatePlaylistDTO,
    file?: Express.Multer.File
  ) {
    const slug = await generateSafeSlug(Playlist, data.name);

    const playlist = await Playlist.create({
      name: data.name,
      slug,
      user: userId,
      description: data.description,
      isPublic: data.isPublic === "true", // Default true nếu ko gửi
      coverImage: file ? file.path : undefined,
      tracks: [],
    });

    return playlist;
  }

  /**
   * 2. LẤY DANH SÁCH CỦA TÔI (My Library)
   */
  async getMyPlaylists(userId: string) {
    return await Playlist.find({ user: userId })
      .sort({ updatedAt: -1 })
      .select("name slug coverImage totalTracks isPublic");
  }

  /**
   * 3. LẤY CHI TIẾT (Public hoặc Owner)
   */
  async getPlaylistDetail(slugOrId: string, currentUserId?: string) {
    const isId = slugOrId.match(/^[0-9a-fA-F]{24}$/);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const playlist = await Playlist.findOne(query)
      .populate("user", "fullName avatar") // Thông tin người tạo
      .populate({
        path: "tracks",
        match: { status: "ready" }, // Chỉ lấy bài đã active
        populate: { path: "artist", select: "fullName avatar" }, // Lấy tên ca sĩ của bài hát
        select: "title originalUrl hlsUrl duration coverImage artist",
      });

    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    // Check quyền riêng tư
    const isOwner =
      currentUserId && playlist.user._id.toString() === currentUserId;
    if (!playlist.isPublic && !isOwner) {
      throw new ApiError(httpStatus.FORBIDDEN, "Playlist này là riêng tư");
    }

    return playlist;
  }

  /**
   * 4. THÊM BÀI HÁT
   */
  async addTrack(playlistId: string, trackId: string, userId: string) {
    const playlist = await Playlist.findById(playlistId);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    // Check chủ sở hữu
    if (playlist.user.toString() !== userId) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa playlist này"
      );
    }

    // Check bài hát tồn tại
    const track = await Track.findById(trackId);
    if (!track)
      throw new ApiError(httpStatus.NOT_FOUND, "Bài hát không tồn tại");

    // Thêm vào mảng (tránh trùng lặp)
    await Playlist.findByIdAndUpdate(playlistId, {
      $addToSet: { tracks: trackId },
    });

    return true;
  }

  /**
   * 5. XÓA BÀI HÁT
   */
  async removeTrack(playlistId: string, trackId: string, userId: string) {
    const playlist = await Playlist.findById(playlistId);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    if (playlist.user.toString() !== userId) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa playlist này"
      );
    }

    await Playlist.findByIdAndUpdate(playlistId, {
      $pull: { tracks: trackId },
    });

    return true;
  }

  /**
   * 6. CẬP NHẬT THÔNG TIN (Tên, Ảnh, Public)
   */
  async updatePlaylist(
    playlistId: string,
    userId: string,
    data: UpdatePlaylistDTO,
    file?: Express.Multer.File
  ) {
    const playlist = await Playlist.findById(playlistId);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    if (playlist.user.toString() !== userId) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa playlist này"
      );
    }

    if (data.name) playlist.name = data.name;
    if (data.description) playlist.description = data.description;
    if (data.isPublic) playlist.isPublic = data.isPublic === "true";
    if (file) playlist.coverImage = file.path;

    await playlist.save();
    return playlist;
  }

  /**
   * 7. XÓA PLAYLIST
   */
  async deletePlaylist(playlistId: string, userId: string) {
    const playlist = await Playlist.findById(playlistId);
    if (!playlist)
      throw new ApiError(httpStatus.NOT_FOUND, "Playlist not found");

    if (playlist.user.toString() !== userId) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa playlist này"
      );
    }

    await playlist.deleteOne();
    return true;
  }
}

export default new PlaylistService();
