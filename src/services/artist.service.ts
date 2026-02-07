import mongoose, { Types } from "mongoose";
import Artist from "../models/Artist";
import User from "../models/User";
import Album from "../models/Album";
import Track from "../models/Track";
import Follow from "../models/Follow"; // Import bảng Follow
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug } from "../utils/slug";
import { deleteFileFromCloud } from "../utils/cloudinary";
import { parseGenreIds, parseTags } from "../utils/helper";
import {
  CreateArtistInput,
  UpdateArtistInput,
  ArtistFilterInput,
} from "../validations/artist.validation";
import Genre from "../models/Genre";

class ArtistService {
  // ==========================================
  // 🟢 PUBLIC METHODS
  // ==========================================

  /**
   * 1. GET DETAIL (Fix: Query bảng Follow & Return Full Info)
   */
  async getArtistDetail(slugOrId: string, currentUserId?: string) {
    // 1. Xác định ID hay Slug
    const isId = /^[0-9a-fA-F]{24}$/.test(slugOrId);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    // 2. Fetch thông tin Artist trước (Nhẹ)
    const artist = await Artist.findOne({ ...query, isActive: true })
      .populate("genres", "name slug color")
      .lean();

    if (!artist) {
      throw new ApiError(httpStatus.NOT_FOUND, "Nghệ sĩ không tồn tại");
    }

    const artistId = artist._id;

    // 3. 🔥 QUERY PARALLEL: Chạy song song 3 tác vụ nặng để tối ưu thời gian
    // - Lấy trạng thái Follow (nếu đã login)
    // - Lấy 5 bài hát hot nhất (Top Tracks)
    // - Lấy danh sách Album mới nhất
    const [isFollowed, topTracks, albums] = await Promise.all([
      // A. Check Follow
      currentUserId
        ? Follow.exists({ follower: currentUserId, following: artistId })
        : Promise.resolve(null),

      // B. Get Top 5 Popular Tracks
      Track.find({ artist: artistId, status: "ready", isPublic: true })
        .sort({ playCount: -1 }) // Sắp xếp theo lượt nghe
        .limit(5)
        .populate("album", "title coverImage") // Populate nhẹ album để lấy ảnh
        .lean(),

      // C. Get Albums (Discography)
      Album.find({ artist: artistId, isPublic: true })
        .sort({ releaseYear: -1 }) // Mới nhất lên đầu
        .limit(10) // Lấy 10 album gần nhất
        .populate("artist", "name")
        .lean(),
    ]);

    // 4. Trả về cấu trúc dữ liệu tổng hợp (Aggregated Data)
    return {
      artist: {
        ...artist,
        isFollowed: !!isFollowed, // Convert to boolean
      },
      topTracks, // Frontend dùng để render list "Phổ biến"
      albums, // Frontend dùng để render grid "Album"
    };
  }

  /**
   * 2. GET LIST (Advanced Search & Filter)
   */
  async getArtists(queryInput: ArtistFilterInput) {
    const {
      page = 1,
      limit = 12,
      keyword,
      genreId,
      nationality,
      isVerified,
      sort,
      isActive,
    } = queryInput;

    const skip = (page - 1) * limit;
    const filter: any = {};

    // 🔥 Search Logic: Tìm cả Name và Aliases (Tên gọi khác)
    if (keyword) {
      filter.$or = [
        { name: { $regex: keyword, $options: "i" } },
        { aliases: { $regex: keyword, $options: "i" } },
      ];
    }

    if (genreId) filter.genres = genreId;
    if (nationality) filter.nationality = nationality;
    if (isVerified) filter.isVerified = isVerified;
    if (isActive) {
      filter.isActive = isActive;
    }

    // Sort Logic
    let sortOption: any = { totalPlays: -1 }; // Mặc định phổ biến

    switch (sort) {
      case "popular":
        sortOption = { totalPlays: -1, totalFollowers: -1 };
        break;
      case "monthlyListeners":
        sortOption = { monthlyListeners: -1 };
        break; // Sort theo Monthly Listeners
      case "newest":
        sortOption = { createdAt: -1 };
        break;
      case "name":
        sortOption = { name: 1 };
        break;
    }

    const [artists, total] = await Promise.all([
      Artist.find(filter)
        .populate("genres", "name")
        .skip(skip)
        .limit(Number(limit))
        .sort(sortOption)
        .lean(),
      Artist.countDocuments(filter),
    ]);

    return {
      data: artists,
      meta: {
        totalItems: total,
        page: Number(page),
        pageSize: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  // ==========================================
  // 🔴 ADMIN / WRITE METHODS
  // ==========================================

  /**
   * CREATE ARTIST (ADMIN)
   */
  async createArtistByAdmin(
    data: CreateArtistInput,
    files?: { [fieldname: string]: Express.Multer.File[] },
  ) {
    // 1. Kiểm tra tồn tại (Case-insensitive để tránh "Sơn Tùng" và "sơn tùng")
    const existingArtist = await Artist.findOne({
      name: { $regex: new RegExp(`^${data.name}$`, "i") },
    });
    if (existingArtist) {
      throw new ApiError(httpStatus.BAD_REQUEST, "Tên nghệ sĩ này đã tồn tại");
    }

    const slug = await generateSafeSlug(Artist, data.name);

    // 2. Thu thập đường dẫn file
    const avatar = files?.["avatar"]?.[0]?.path || "";
    const coverImage = files?.["coverImage"]?.[0]?.path || "";
    const galleryImages = files?.["images"]?.map((f) => f.path) || [];

    const genres = parseGenreIds(data.genreIds);
    const aliases = parseTags(data.aliases);

    // 3. Sử dụng Mongoose Session để Rollback nếu lỗi (Chuẩn Transaction)
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      let userId = null;
      if (data.userId) {
        const user = await User.findById(data.userId).session(session);
        if (!user)
          throw new ApiError(httpStatus.NOT_FOUND, "User ID không tồn tại");

        const hasProfile = await Artist.exists({ user: data.userId }).session(
          session,
        );
        if (hasProfile)
          throw new ApiError(
            httpStatus.BAD_REQUEST,
            "User này đã liên kết với một Artist khác",
          );

        userId = data.userId;
      }

      // 4. Tạo Artist
      const newArtist = await Artist.create(
        [
          {
            ...data,
            slug,
            user: userId,
            avatar,
            coverImage,
            images: galleryImages,
            genres,
            aliases,
            socialLinks: {
              facebook: data.facebook || "",
              instagram: data.instagram || "",
              twitter: data.twitter || "",
              website: data.website || "",
              spotify: data.spotify || "",
              youtube: data.youtube || "",
            },
          },
        ],
        { session },
      );

      const artist = newArtist[0];

      // 5. Cập nhật các quan hệ liên quan
      if (userId) {
        await User.findByIdAndUpdate(
          userId,
          {
            role: "artist",
            artistProfile: artist._id,
          },
          { session },
        );
      }

      if (genres.length > 0) {
        await Genre.updateMany(
          { _id: { $in: genres } },
          { $inc: { artistCount: 1 } },
          { session },
        );
      }

      await session.commitTransaction();
      return artist;
    } catch (error) {
      await session.abortTransaction();
      // 🔥 Rollback file trên Cloudinary nếu DB lỗi
      const allFiles = [avatar, coverImage, ...galleryImages].filter(Boolean);
      allFiles.forEach((path) =>
        deleteFileFromCloud(path, "image").catch(null),
      );
      throw error;
    } finally {
      session.endSession();
    }
  }

  /**
   * UPDATE ARTIST (ADMIN)
   */
  async updateArtistByAdmin(
    id: string,
    data: UpdateArtistInput,
    files?: { [fieldname: string]: Express.Multer.File[] },
  ) {
    const artist = await Artist.findById(id);
    if (!artist)
      throw new ApiError(httpStatus.NOT_FOUND, "Không tìm thấy nghệ sĩ");

    // --- A. USER SWAP LOGIC (Sửa lỗi Logic Logic) ---
    if (
      data.userId !== undefined &&
      String(data.userId) !== String(artist.user)
    ) {
      // 1. Gỡ User cũ (nếu có)
      if (artist.user) {
        await User.findByIdAndUpdate(artist.user, {
          role: "user",
          artistProfile: null,
        });
      }

      // 2. Gán User mới (nếu có)
      if (data.userId) {
        const newUser = await User.findById(data.userId);
        if (!newUser)
          throw new ApiError(httpStatus.NOT_FOUND, "User mới không tồn tại");

        await User.findByIdAndUpdate(data.userId, {
          role: "artist",
          artistProfile: artist._id,
        });
        artist.user = data.userId as any;
      } else {
        artist.user = null as any;
      }
    }

    // --- B. XỬ LÝ GENRES (Tối ưu Incremental Update) ---
    if (data.genreIds) {
      const newGenreIds = parseGenreIds(data.genreIds);
      const oldIds = artist.genres.map((id) => id.toString());
      const newIds = newGenreIds.map((id) => id.toString());

      const added = newIds.filter((id) => !oldIds.includes(id));
      const removed = oldIds.filter((id) => !newIds.includes(id));

      await Promise.all([
        added.length &&
          Genre.updateMany(
            { _id: { $in: added } },
            { $inc: { artistCount: 1 } },
          ),
        // Tìm đoạn removed.length
        removed.length &&
          Genre.updateMany(
            {
              _id: { $in: removed },
              artistCount: { $gt: 0 }, // <--- THÊM DÒNG NÀY
            },
            { $inc: { artistCount: -1 } },
          ),
      ]);
      artist.genres = newGenreIds;
    }

    // --- C. XỬ LÝ HÌNH ẢNH & GALLERY ---
    // Avatar & Cover
    if (files?.["avatar"]?.[0]) {
      if (artist.avatar)
        await deleteFileFromCloud(artist.avatar, "image").catch(null);
      artist.avatar = files["avatar"][0].path;
    }

    if (files?.["coverImage"]?.[0]) {
      if (artist.coverImage)
        await deleteFileFromCloud(artist.coverImage, "image").catch(null);
      artist.coverImage = files["coverImage"][0].path;
    }

    // Gallery: So sánh danh sách ảnh cũ được giữ lại và ảnh mới upload
    const keptImages = data.keptImages
      ? parseTags(data.keptImages)
      : artist.images;
    const deletedImages = artist.images.filter(
      (img) => !keptImages.includes(img),
    );

    // Xóa ảnh bị loại bỏ khỏi Cloudinary
    deletedImages.forEach((img) =>
      deleteFileFromCloud(img, "image").catch(null),
    );

    const newUploads = files?.["images"]?.map((f) => f.path) || [];
    artist.images = [...keptImages, ...newUploads];

    // --- D. UPDATE FIELDS CÒN LẠI ---
    Object.assign(artist, {
      name: data.name || artist.name,
      bio: data.bio ?? artist.bio,
      nationality: data.nationality || artist.nationality,
      themeColor: data.themeColor || artist.themeColor,
      isVerified: data.isVerified ?? artist.isVerified,
      aliases: data.aliases ? parseTags(data.aliases) : artist.aliases,
      socialLinks: {
        ...artist.socialLinks,
        ...data, // Chỉ cần spread data vào nếu key trùng với socialLinks
      },
    });

    if (data.name && data.name !== artist.name) {
      artist.slug = await generateSafeSlug(Artist, data.name);
    }

    return await artist.save();
  }

  /**
   * 5. TOGGLE STATUS
   */
  async toggleStatus(id: string) {
    const artist = await Artist.findById(id);
    if (!artist) throw new ApiError(httpStatus.NOT_FOUND, "Not found");
    artist.isActive = !artist.isActive;
    await artist.save();
    return artist;
  }

  /**
   * 6. DELETE ARTIST
   */
  async deleteArtist(id: string) {
    const artist = await Artist.findById(id);
    if (!artist) throw new ApiError(httpStatus.NOT_FOUND, "Not found");

    // Check Ràng buộc
    const hasAlbums = await Album.exists({ artist: id });
    const hasTracks = await Track.exists({ artist: id });
    if (hasAlbums || hasTracks) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Không thể xóa Artist vẫn còn Album/Track",
      );
    }

    // 1. Unlink User
    if (artist.user) {
      await User.findByIdAndUpdate(artist.user, {
        role: "user",
        artistProfile: null,
      });
    }

    // 2. Xóa Follows
    await Follow.deleteMany({ following: id });

    // 3. Clean Files (Avatar, Cover, Gallery)
    if (artist.avatar)
      await deleteFileFromCloud(artist.avatar, "image").catch(console.error);
    if (artist.coverImage)
      await deleteFileFromCloud(artist.coverImage, "image").catch(
        console.error,
      );
    if (artist.images && artist.images.length > 0) {
      artist.images.forEach((img) =>
        deleteFileFromCloud(img, "image").catch(console.error),
      );
    }
    // Trước khi deleteOne:
    // Trước khi deleteOne
    if (artist.genres && artist.genres.length > 0) {
      await Genre.updateMany(
        {
          _id: { $in: artist.genres },
          artistCount: { $gt: 0 }, // <--- THÊM DÒNG NÀY
        },
        { $inc: { artistCount: -1 } },
      );
    }
    await artist.deleteOne();
    return true;
  }

  /**
   * 7. SELF UPDATE (Cho Artist tự sửa profile)
   * Giới hạn quyền: Không được sửa Tên, UserID, Verified Status...
   */
  /**
   * 7. SELF UPDATE (Cho Artist tự sửa profile)
   */
  async updateMyProfile(userId: string, data: any, files: any) {
    // 1. Tìm xem User này đang sở hữu Artist nào
    const artist = await Artist.findOne({ user: userId });

    if (!artist) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        "Bạn chưa có hồ sơ Nghệ sĩ để chỉnh sửa",
      );
    }

    // 2. 🔥 SECURITY CHECK (Quan trọng)
    // Vì hàm updateArtistByAdmin rất quyền lực (đổi được cả user, verified...),
    // ta cần xóa các field nhạy cảm khỏi data trước khi truyền vào.
    delete data.userId; // Không cho tự đổi chủ
    delete data.isVerified; // Không cho tự cấp tích xanh
    delete data.name; // (Tùy chọn) Thường tên nghệ sĩ cần Admin duyệt mới được đổi

    // 3. Gọi lại hàm update chính (Reuse Logic)
    // Lưu ý: Phải gọi đúng tên hàm update bạn đã viết ở trên (updateArtistByAdmin)
    return this.updateArtistByAdmin(artist._id.toString(), data, files);
  }
}

export default new ArtistService();
