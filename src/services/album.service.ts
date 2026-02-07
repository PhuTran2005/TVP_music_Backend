import mongoose, { Types } from "mongoose";
import Album from "../models/Album";
import Track from "../models/Track";
import Artist from "../models/Artist";
import User, { IUser } from "../models/User";
import ApiError from "../utils/ApiError";
import httpStatus from "http-status";
import { generateSafeSlug } from "../utils/slug";
import { deleteFileFromCloud } from "../utils/cloudinary";
import {
  AlbumFilterInput,
  CreateAlbumInput,
  UpdateAlbumInput,
} from "../validations/album.validation";
import { parseGenreIds, parseTags } from "../utils/helper";
import Genre from "../models/Genre";

class AlbumService {
  /**
   * 1. CREATE ALBUM
   */
  async createAlbum(
    currentUser: IUser,
    data: CreateAlbumInput,
    file?: Express.Multer.File
  ) {
    let targetArtistId: string;

    // A. Xác định Artist
    if (currentUser.role === "admin") {
      if (!data.artist) {
        throw new ApiError(httpStatus.BAD_REQUEST, "Admin phải chọn Nghệ sĩ");
      }
      targetArtistId = data.artist;
    } else {
      if (!currentUser.artistProfile) {
        throw new ApiError(httpStatus.FORBIDDEN, "Bạn chưa có hồ sơ Nghệ sĩ");
      }
      targetArtistId = currentUser.artistProfile.toString();
    }

    const artist = await Artist.findById(targetArtistId);
    if (!artist)
      throw new ApiError(httpStatus.NOT_FOUND, "Nghệ sĩ không tồn tại");

    // B. Prepare Data
    const genreIds = parseGenreIds(data.genreIds);
    const tagsArray = parseTags(data.tags); // Helper parse array string -> array
    const slug = await generateSafeSlug(Album, data.title);
    const coverPath = file ? file.path : "";

    let newAlbumId: Types.ObjectId | null = null;

    try {
      const album = await Album.create({
        ...data, // Gộp title, description, label, upc, copyright, themeColor
        slug,
        artist: targetArtistId,
        type: data.type || "album",
        genres: genreIds,
        tags: tagsArray,

        releaseDate: data.releaseDate ? new Date(data.releaseDate) : new Date(),
        // releaseYear tự tính trong Middleware model

        coverImage: coverPath,
        isPublic: String(data.isPublic) === "true",

        // Init Counters
        totalTracks: 0,
        totalDuration: 0,
        playCount: 0,
        likeCount: 0,
      });

      newAlbumId = album._id;

      // C. Update Artist Counter
      await Artist.findByIdAndUpdate(targetArtistId, {
        $inc: { totalAlbums: 1 },
      });
      if (genreIds.length > 0) {
        await Genre.updateMany(
          { _id: { $in: genreIds } },
          { $inc: { albumCount: 1 } }
        );
      }
      return album;
    } catch (error) {
      if (coverPath)
        await deleteFileFromCloud(coverPath, "image").catch(console.error);
      if (newAlbumId) await Album.findByIdAndDelete(newAlbumId);
      throw error;
    }
  }

  /**
   * 2. UPDATE ALBUM
   */
  async updateAlbum(
    id: string,
    currentUser: IUser,
    data: UpdateAlbumInput,
    file?: Express.Multer.File
  ) {
    const album = await Album.findById(id);
    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Album not found");

    const isOwner =
      currentUser.artistProfile &&
      album.artist.toString() === currentUser.artistProfile.toString();
    if (currentUser.role !== "admin" && !isOwner) {
      throw new ApiError(httpStatus.FORBIDDEN, "Không có quyền chỉnh sửa");
    }

    // A. Logic Đổi Artist (Admin Only)
    if (data.artist && data.artist !== album.artist.toString()) {
      if (currentUser.role !== "admin")
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "Chỉ Admin mới được đổi Artist"
        );

      const newArtistExists = await Artist.exists({ _id: data.artist });
      if (!newArtistExists)
        throw new ApiError(httpStatus.BAD_REQUEST, "Artist mới không tồn tại");

      await Artist.findByIdAndUpdate(album.artist, {
        $inc: { totalAlbums: -1 },
      });
      await Artist.findByIdAndUpdate(data.artist, { $inc: { totalAlbums: 1 } });

      album.artist = new mongoose.Types.ObjectId(data.artist);
    }

    // B. Update Metadata
    if (data.title) album.title = data.title;
    if (data.description) album.description = data.description;
    if (data.type) album.type = data.type;

    // New Fields
    if (data.label) album.label = data.label;
    if (data.upc) album.upc = data.upc;
    if (data.copyright) album.copyright = data.copyright;
    if (data.themeColor) album.themeColor = data.themeColor;

    if (data.releaseDate) {
      album.releaseDate = new Date(data.releaseDate);
      album.releaseYear = album.releaseDate.getFullYear();
    }

    if (data.genreIds) {
      const newGenreIds = parseGenreIds(data.genreIds);
      const oldGenreIdsStr = album.genres.map((id: any) => id.toString());
      const newGenreIdsStr = newGenreIds.map((id: any) => id.toString());

      const addedGenres = newGenreIdsStr.filter(
        (id) => !oldGenreIdsStr.includes(id)
      );
      const removedGenres = oldGenreIdsStr.filter(
        (id) => !newGenreIdsStr.includes(id)
      );

      const promises = [];
      if (addedGenres.length > 0) {
        promises.push(
          Genre.updateMany(
            { _id: { $in: addedGenres } },
            { $inc: { albumCount: 1 } }
          )
        );
      }
      // 2. 🔥 FIX: Giảm count cho Genre bị gỡ (Thêm điều kiện $gt: 0)
      if (removedGenres.length > 0) {
        promises.push(
          Genre.updateMany(
            {
              _id: { $in: removedGenres },
              albumCount: { $gt: 0 }, // Chỉ trừ nếu đang > 0
            },
            { $inc: { albumCount: -1 } }
          )
        );
      }

      await Promise.all(promises);
      album.genres = newGenreIds;
    }
    if (data.tags) album.tags = parseTags(data.tags);

    if (data.isPublic !== undefined) {
      album.isPublic = String(data.isPublic) === "true";
    }

    // C. Update Image
    if (file) {
      if (album.coverImage && !album.coverImage.includes("default")) {
        await deleteFileFromCloud(album.coverImage, "image").catch(
          console.error
        );
      }
      album.coverImage = file.path;
    }

    await album.save();
    return album;
  }

  /**
   * 3. GET LIST (Advanced Sort)
   */
  async getAlbums(filter: AlbumFilterInput) {
    const {
      page,
      limit,
      keyword,
      artistId,
      year,
      genreId,
      type,
      sort,
      isPublic,
    } = filter;
    const skip = (page - 1) * limit;
    const query: any = {};

    if (keyword) query.title = { $regex: keyword, $options: "i" };
    if (artistId) query.artist = artistId;
    if (year) query.releaseYear = year;
    if (genreId) query.genres = genreId;
    if (type) query.type = type;
    if (isPublic !== undefined) query.isPublic = isPublic;
    // Sorting Logic
    let sortOption: any = { releaseDate: -1 };
    if (sort === "popular") sortOption = { playCount: -1 }; // Sắp xếp theo lượt nghe
    if (sort === "oldest") sortOption = { releaseDate: 1 };
    if (sort === "name") sortOption = { title: 1 };

    const [albums, total] = await Promise.all([
      Album.find(query)
        .populate("artist", "name avatar slug")
        .select("-tracks") // Ẩn track
        .skip(skip)
        .limit(limit)
        .sort(sortOption)
        .lean(),
      Album.countDocuments(query),
    ]);

    return {
      data: albums,
      meta: {
        totalItems: total,
        page: Number(page),
        pageSize: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  // Các method deleteAlbum, getAlbumDetail giữ nguyên logic
  /**
   * 3. DELETE ALBUM (Fix: Giảm Counter & Unlink Tracks)
   */
  async deleteAlbum(id: string, currentUser: IUser) {
    const album = await Album.findById(id);
    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Not found");

    const isOwner =
      currentUser.artistProfile &&
      album.artist.toString() === currentUser.artistProfile.toString();

    if (currentUser.role !== "admin" && !isOwner) {
      throw new ApiError(httpStatus.FORBIDDEN, "Không có quyền xóa");
    }

    // 1. Unlink Tracks (Quan trọng: Không xóa track, chỉ gỡ khỏi album)
    // Các bài hát này sẽ trở thành Single (album = null)
    // Đồng thời giảm Duration của Album về 0 (đã xóa album thì ko cần quan tâm, nhưng logic clean là vậy)
    await Track.updateMany({ album: id }, { $unset: { album: "" } });

    // 2. 🔥 DECREMENT COUNTER (Giảm số lượng album của Artist)
    if (album.artist) {
      await Artist.findByIdAndUpdate(album.artist, {
        $inc: { totalAlbums: -1 },
      });
    }

    if (album.genres && album.genres.length > 0) {
      await Genre.updateMany(
        {
          _id: { $in: album.genres },
          albumCount: { $gt: 0 }, // 🔥 FIX: Chỉ trừ nếu đang > 0
        },
        { $inc: { albumCount: -1 } }
      );
    }
    // 3. Xóa ảnh trên Cloud
    if (album.coverImage) {
      deleteFileFromCloud(album.coverImage, "image").catch(console.error);
    }
    // 4. Xóa Album DB
    await album.deleteOne();

    return { message: "Xóa album thành công" };
  }

  /**
   * 4. GET DETAIL
   */
  async getAlbumDetail(
    slugOrId: string,
    currentUserId?: string,
    userRole?: string
  ) {
    const isId = /^[0-9a-fA-F]{24}$/.test(slugOrId);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const album = await Album.findOne(query)
      .populate("artist", "name avatar slug isVerified")
      .populate("genres", "name slug")
      // Populate Tracks thông qua Virtual Field (Schema đã định nghĩa)
      .populate({
        path: "tracks",
        match: { status: "ready" }, // Chỉ lấy bài đã xử lý xong
        select: "title slug duration coverImage playCount trackUrl isPublic",
        options: { sort: { trackNumber: 1, createdAt: 1 } },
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

    if (!album) throw new ApiError(httpStatus.NOT_FOUND, "Album not found");

    // Logic Check Private
    if (!album.isPublic) {
      // Logic: Chỉ Owner và Admin được xem
      const albumArtistId =
        (album.artist as any)._id?.toString() || album.artist.toString();

      const isOwner =
        currentUserId &&
        // Admin
        (userRole === "admin" ||
          // User sở hữu Artist Profile này
          (await User.exists({
            _id: currentUserId,
            artistProfile: albumArtistId,
          })));

      if (!isOwner) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "Album này đang ở chế độ riêng tư"
        );
      }
    }

    return album;
  }
}

export default new AlbumService();
