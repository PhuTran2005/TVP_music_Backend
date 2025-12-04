import Artist from "../models/Artist";
import User from "../models/User";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { UpdateArtistDTO, ArtistFilterDTO } from "../dtos/artist.dto";

class ArtistService {
  /**
   * 1. LẤY CHI TIẾT NGHỆ SĨ (Public Profile)
   * Tìm bằng Slug (thân thiện SEO) hoặc ID
   */
  async getArtistDetail(slugOrId: string, currentUserId?: string) {
    const isId = slugOrId.match(/^[0-9a-fA-F]{24}$/);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const artist = await Artist.findOne(query).select("-__v");

    if (!artist)
      throw new ApiError(httpStatus.NOT_FOUND, "Nghệ sĩ không tồn tại");

    // Check xem user hiện tại có đang follow artist này không
    let isFollowed = false;
    if (currentUserId) {
      const user = await User.findById(currentUserId);
      // Ép kiểu any để tránh lỗi TS check ObjectId vs String
      if (user && user.following.includes(artist._id as any)) {
        isFollowed = true;
      }
    }

    return { ...artist.toObject(), isFollowed };
  }

  /**
   * 2. LẤY DANH SÁCH NGHỆ SĨ (Browse/Search)
   */
  async getArtists(filter: ArtistFilterDTO) {
    const { page, limit, keyword, genres } = filter;
    const skip = (page - 1) * limit;
    const query: any = {};

    if (keyword) query.$text = { $search: keyword }; // Tìm theo tên
    if (genres) query.genres = genres;

    const artists = await Artist.find(query)
      .skip(skip)
      .limit(limit)
      .sort({ totalFollowers: -1 }); // Xếp theo độ hot (nhiều follow nhất)

    const total = await Artist.countDocuments(query);

    return { artists, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * 3. CẬP NHẬT PROFILE NGHỆ SĨ (Dành cho Artist quản lý page của mình)
   */
  async updateArtistProfile(
    userId: string,
    data: UpdateArtistDTO,
    files: { [fieldname: string]: Express.Multer.File[] }
  ) {
    // Tìm Artist Profile gắn với User này
    const artist = await Artist.findOne({ user: userId });
    if (!artist)
      throw new ApiError(httpStatus.FORBIDDEN, "Bạn chưa có hồ sơ nghệ sĩ");

    // Update text info
    if (data.bio) artist.bio = data.bio;

    let genreIds = [];
    if (data.genres) {
      // Nếu gửi dạng "['id1', 'id2']" -> Parse ra
      genreIds =
        typeof data.genres === "string" ? JSON.parse(data.genres) : data.genres;
    }
    if (data.genres) artist.genres = genreIds;
    if (data.socialLinks) artist.socialLinks = data.socialLinks;

    // Update images (Nếu có upload)
    if (files?.["avatar"]?.[0]) {
      artist.avatar = files["avatar"][0].path;
    }
    if (files?.["coverImage"]?.[0]) {
      artist.coverImage = files["coverImage"][0].path; // Ảnh bìa to (Banner)
    }

    await artist.save();
    return artist;
  }

  /**
   * 4. LẤY ARTIST CỦA TÔI (Dành cho trang quản lý của Artist)
   */
  async getMyArtistProfile(userId: string) {
    const artist = await Artist.findOne({ user: userId });
    if (!artist) throw new ApiError(404, "Profile not found");
    return artist;
  }
}

export default new ArtistService();
