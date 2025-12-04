import httpStatus from "http-status";
import Track, { ITrack } from "../models/Track";
import User, { IUser } from "../models/User";
import Album from "../models/Album";
import ApiError from "../utils/ApiError";
import {
  CreateTrackDTO,
  TrackFilterDTO,
  UpdateTrackDTO,
} from "../dtos/track.dto";
import { addTranscodeJob } from "../queue/producer";
import { generateSafeSlug } from "../utils/slug";

class TrackService {
  /**
   * 1. CREATE TRACK (Xử lý Admin vs Artist)
   */
  async createTrack(
    currentUser: IUser, // User đang thực hiện hành động
    data: CreateTrackDTO,
    files: { [fieldname: string]: Express.Multer.File[] }
  ): Promise<ITrack> {
    // --- A. XÁC ĐỊNH "CHỦ SỞ HỮU" BÀI HÁT ---
    let targetArtistId = currentUser._id.toString();

    if (currentUser.role === "admin" && data.artistId) {
      // Nếu là Admin và có chỉ định artistId -> Upload hộ
      const targetUser = await User.findById(data.artistId);
      if (!targetUser)
        throw new ApiError(
          httpStatus.NOT_FOUND,
          "Nghệ sĩ chỉ định không tồn tại"
        );
      if (targetUser.role !== "artist")
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          "User này không phải là Artist"
        );

      targetArtistId = data.artistId;
    } else if (currentUser.role === "artist") {
      // Nếu là Artist -> Bắt buộc là chính mình
      targetArtistId = currentUser._id.toString();
    }

    // --- B. VALIDATE FILES ---
    if (!files || !files["audio"] || files["audio"].length === 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, "Vui lòng upload file nhạc");
    }
    const audioFile = files["audio"][0];

    // --- C. XỬ LÝ ẢNH BÌA ---
    let coverImageUrl = "";

    // Ưu tiên 1: Ảnh upload kèm
    if (files["coverImage"] && files["coverImage"].length > 0) {
      coverImageUrl = files["coverImage"][0].path;
    }
    // Ưu tiên 2: Ảnh của Album
    else if (data.albumId) {
      const album = await Album.findById(data.albumId);
      if (!album)
        throw new ApiError(httpStatus.NOT_FOUND, "Album không tồn tại");

      // Album phải thuộc về Artist sở hữu bài hát
      if (album.artist.toString() !== targetArtistId) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "Album không thuộc về nghệ sĩ này"
        );
      }
      coverImageUrl = album.coverImage || "";
    }
    // Ưu tiên 3: Avatar của Artist sở hữu
    else {
      const artistOwner = await User.findById(targetArtistId);
      coverImageUrl = artistOwner?.avatar || "";
    }

    // --- D. TẠO & LƯU ---
    const slug = await generateSafeSlug(Track, data.title);
    let genreIds = [];
    if (data.genres) {
      // Nếu gửi dạng "['id1', 'id2']" -> Parse ra
      genreIds =
        typeof data.genres === "string" ? JSON.parse(data.genres) : data.genres;
    }
    const track = await Track.create({
      title: data.title,
      slug,
      artist: targetArtistId, // Lưu ID người sở hữu (ko phải người upload nếu là admin)
      album: data.albumId || undefined,
      genres: genreIds,
      description: data.description,
      originalUrl: audioFile.path,
      coverImage: coverImageUrl,
      status: "pending",
      isPublic: data.isPublic === "true",
      duration: 0,
      playCount: 0,
    });

    // --- E. TRANSCODE QUEUE ---
    try {
      await addTranscodeJob({
        trackId: track._id.toString(),
        fileUrl: track.originalUrl,
        fileName: track.title,
      });
    } catch (error) {
      await Track.findByIdAndDelete(track._id);
      throw new ApiError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Lỗi hệ thống queue"
      );
    }

    return track;
  }

  /**
   * 2. UPDATE TRACK
   * Logic: Chỉ chủ sở hữu hoặc Admin mới được sửa
   */
  async updateTrack(
    trackId: string,
    currentUser: IUser,
    data: UpdateTrackDTO,
    file?: Express.Multer.File // Ảnh bìa mới (nếu có)
  ) {
    const track = await Track.findById(trackId);
    if (!track)
      throw new ApiError(httpStatus.NOT_FOUND, "Bài hát không tồn tại");

    // Check quyền: Admin HOẶC Chính chủ
    if (
      currentUser.role !== "admin" &&
      track.artist.toString() !== currentUser._id.toString()
    ) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền chỉnh sửa bài hát này"
      );
    }

    // Update fields
    if (data.title) {
      track.title = data.title;
      // Tùy chọn: Có update slug không? Thường là không để giữ SEO
      // track.slug = await generateSafeSlug(Track, data.title);
    }

    let genreIds = [];
    if (data.genres) {
      // Nếu gửi dạng "['id1', 'id2']" -> Parse ra
      genreIds =
        typeof data.genres === "string" ? JSON.parse(data.genres) : data.genres;
    }
    if (data.genres) track.genres = genreIds;
    if (data.description) track.description = data.description;
    if (data.isPublic !== undefined) track.isPublic = data.isPublic === "true";
    if (data.albumId) {
      // Logic check album owner...
      track.album = data.albumId as any;
    }

    // Update Cover Image
    if (file) {
      track.coverImage = file.path;
    }

    await track.save();
    return track;
  }

  /**
   * 3. DELETE TRACK
   */
  async deleteTrack(trackId: string, currentUser: IUser) {
    const track = await Track.findById(trackId);
    if (!track)
      throw new ApiError(httpStatus.NOT_FOUND, "Bài hát không tồn tại");

    // Check quyền
    if (
      currentUser.role !== "admin" &&
      track.artist.toString() !== currentUser._id.toString()
    ) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa bài hát này"
      );
    }

    await track.deleteOne();
    // TODO: Gửi event xóa file trên Cloudinary (Nâng cao)

    return true;
  }

  // ... (Giữ nguyên getTracks và getTrackDetail cũ)

  /**
   * 2. GET TRACKS (Kèm logic Like)
   */
  async getTracks(filter: TrackFilterDTO, userId?: string) {
    const { page, limit, keyword, artistId, genre } = filter;
    const skip = (page - 1) * limit;

    // Chỉ lấy bài đã ready và public
    const query: any = { status: "ready", isPublic: true };

    if (keyword) query.$text = { $search: keyword };
    if (artistId) query.artist = artistId;
    if (genre) query.genre = genre;

    const tracksDocs = await Track.find(query)
      .populate("artist", "fullName avatar") // Lấy tên hiển thị
      .populate("album", "title coverImage slug")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    const total = await Track.countDocuments(query);

    // Logic check isLiked
    let likedSet = new Set<string>();
    if (userId) {
      const user = await User.findById(userId).select("likedTracks");
      if (user) {
        user.likedTracks.forEach((id) => likedSet.add(id.toString()));
      }
    }

    const tracks = tracksDocs.map((track) => ({
      ...track.toObject(),
      isLiked: likedSet.has(track._id.toString()),
    }));

    return {
      tracks,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * 3. GET DETAIL
   */
  async getTrackById(slugOrId: string, userId?: string) {
    // Hỗ trợ tìm bằng cả ID và Slug
    const isId = slugOrId.match(/^[0-9a-fA-F]{24}$/);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const trackDoc = await Track.findOne(query)
      .populate("artist", "fullName avatar bio")
      .populate("album", "title coverImage releaseDate");

    if (!trackDoc) {
      throw new ApiError(httpStatus.NOT_FOUND, "Track not found");
    }

    let isLiked = false;
    if (userId) {
      const user = await User.findById(userId);
      if (user && user.likedTracks.includes(trackDoc._id as any)) {
        isLiked = true;
      }
    }

    return {
      ...trackDoc.toObject(),
      isLiked,
    };
  }
}

export default new TrackService();
