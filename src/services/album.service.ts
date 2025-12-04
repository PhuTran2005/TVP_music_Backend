import Album, { IAlbum } from "../models/Album";
import Track from "../models/Track";
import User, { IUser } from "../models/User";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug } from "../utils/slug";
import {
  CreateAlbumDTO,
  UpdateAlbumDTO,
  AlbumFilterDTO,
} from "../dtos/album.dto";

class AlbumService {
  /**
   * 1. TẠO ALBUM
   */
  async createAlbum(
    currentUser: IUser,
    data: CreateAlbumDTO,
    file?: Express.Multer.File
  ) {
    // A. Xác định Artist chủ sở hữu
    let targetArtistId = currentUser._id.toString();

    if (currentUser.role === "admin" && data.artistId) {
      const targetUser = await User.findById(data.artistId);
      if (!targetUser || targetUser.role !== "artist") {
        throw new ApiError(httpStatus.BAD_REQUEST, "Nghệ sĩ không hợp lệ");
      }
      targetArtistId = data.artistId;
    } else if (currentUser.role === "artist") {
      targetArtistId = currentUser._id.toString();
    }
    let genreIds = [];
    if (data.genres) {
      // Nếu gửi dạng "['id1', 'id2']" -> Parse ra
      genreIds =
        typeof data.genres === "string" ? JSON.parse(data.genres) : data.genres;
    }
    // B. Tạo Slug
    const slug = await generateSafeSlug(Album, data.title);

    // C. Lưu DB
    const album = await Album.create({
      title: data.title,
      slug,
      artist: targetArtistId,
      description: data.description,
      type: data.type || "album",
      genres: genreIds,
      releaseDate: data.releaseDate ? new Date(data.releaseDate) : new Date(),
      coverImage: file ? file.path : undefined,
      isPublic: true,
    });

    return album;
  }

  /**
   * 2. LẤY CHI TIẾT (Kèm Tracks)
   */
  async getAlbumDetail(slugOrId: string) {
    const isId = slugOrId.match(/^[0-9a-fA-F]{24}$/);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const album = await Album.findOne(query)
      .populate("artist", "fullName avatar bio")
      .populate({
        path: "tracks", // Virtual populate
        select: "title originalUrl hlsUrl duration coverImage playCount artist",
        match: { status: "ready" }, // Chỉ lấy bài đã xử lý xong
        populate: { path: "artist", select: "fullName" },
      });

    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Album not found");

    return album;
  }

  /**
   * 3. LẤY DANH SÁCH (Filter)
   */
  async getAlbums(filter: AlbumFilterDTO) {
    const { page, limit, keyword, artistId, year } = filter;
    const skip = (page - 1) * limit;
    const query: any = { isPublic: true };

    if (keyword) query.$text = { $search: keyword };
    if (artistId) query.artist = artistId;

    if (year) {
      const startDate = new Date(`${year}-01-01`);
      const endDate = new Date(`${year}-12-31`);
      query.releaseDate = { $gte: startDate, $lte: endDate };
    }

    const albums = await Album.find(query)
      .populate("artist", "fullName avatar")
      .skip(skip)
      .limit(limit)
      .sort({ releaseDate: -1 });

    const total = await Album.countDocuments(query);

    return { albums, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * 4. CẬP NHẬT ALBUM
   */
  async updateAlbum(
    id: string,
    currentUser: IUser,
    data: UpdateAlbumDTO,
    file?: Express.Multer.File
  ) {
    const album = await Album.findById(id);
    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Album not found");

    // Check quyền: Admin hoặc Chính chủ
    if (
      currentUser.role !== "admin" &&
      album.artist.toString() !== currentUser._id.toString()
    ) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền sửa album này"
      );
    }
    let genreIds = [];
    if (data.genres) {
      // Nếu gửi dạng "['id1', 'id2']" -> Parse ra
      genreIds =
        typeof data.genres === "string" ? JSON.parse(data.genres) : data.genres;
    }
    // Update fields
    if (data.title) album.title = data.title;
    if (data.description) album.description = data.description;
    if (data.genres) album.genres = genreIds;
    if (data.type) album.type = data.type;
    if (data.isPublic) album.isPublic = data.isPublic === "true";
    if (file) album.coverImage = file.path;

    await album.save();
    return album;
  }

  /**
   * 5. XÓA ALBUM
   * Logic: Không xóa bài hát, chỉ set field 'album' của bài hát về null
   */
  async deleteAlbum(id: string, currentUser: IUser) {
    const album = await Album.findById(id);
    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Album not found");

    if (
      currentUser.role !== "admin" &&
      album.artist.toString() !== currentUser._id.toString()
    ) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn không có quyền xóa album này"
      );
    }

    // Bước 1: Cập nhật các bài hát trong album này về "Không thuộc album nào"
    await Track.updateMany({ album: id }, { $unset: { album: "" } });

    // Bước 2: Xóa Album
    await album.deleteOne();

    return true;
  }
}

export default new AlbumService();
