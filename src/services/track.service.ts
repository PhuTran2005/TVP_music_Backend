import httpStatus from "http-status";
import { Types } from "mongoose";
import Track, { ITrack } from "../models/Track";
import User, { IUser } from "../models/User";
import Artist from "../models/Artist";
import Album from "../models/Album";
import Genre from "../models/Genre";
import ApiError from "../utils/ApiError";
import { addTranscodeJob, audioQueue } from "../queue/producer";
import { generateSafeSlug } from "../utils/slug";
import { deleteFileFromCloud, deleteTrackFolder } from "../utils/cloudinary";
import path from "path";
import {
  BulkUpdateTrackInput,
  ChangeStatusInput,
  CreateTrackInput,
  TrackFilterInput,
  UpdateTrackInput,
} from "../validations/track.validation";
import { parseGenreIds, parseTags } from "../utils/helper";
import {
  deleteFolderFromB2,
  deleteFromB2,
  deleteFromCloudinary,
} from "../utils/fileCleanup";
type MulterS3File = Express.Multer.File & { location: string; key: string };
class TrackService {
  private getB2KeyFromUrl(url: string): string | null {
    if (!url || !url.includes(process.env.B2_BUCKET_NAME as string))
      return null;
    const parts = url.split(`${process.env.B2_BUCKET_NAME}/`);
    return parts.length > 1 ? parts[1] : null;
  }
  /**
   * 1. CREATE TRACK
   * Logic: Upload -> Tạo DB -> Tăng Counter -> Đẩy Queue
   */
  async createTrack(
    currentUser: IUser,
    data: CreateTrackInput,
    files: { [fieldname: string]: Express.Multer.File[] }
  ): Promise<ITrack> {
    // --- A. PERMISSION CHECK ---
    let targetArtistId: Types.ObjectId;

    if (currentUser.role === "admin") {
      if (!data.artistId)
        throw new ApiError(httpStatus.BAD_REQUEST, "Admin phải chọn Artist");
      targetArtistId = new Types.ObjectId(data.artistId);
    } else {
      const artist = await Artist.findOne({ user: currentUser._id });
      if (!artist)
        throw new ApiError(httpStatus.FORBIDDEN, "Bạn chưa có Profile Nghệ sĩ");
      targetArtistId = artist._id as Types.ObjectId;

      if (data.artistId && data.artistId !== artist._id.toString()) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "Không có quyền upload cho Artist này"
        );
      }
    }

    if (!files["audio"]?.[0]) {
      throw new ApiError(httpStatus.BAD_REQUEST, "Thiếu file Audio");
    }

    // --- B. PREPARE DATA ---
    const audioFile = files["audio"][0] as MulterS3File;
    const duration = Number(data.duration) || 0;

    // Lấy URL Cover (Ưu tiên file upload, nếu không thì lấy từ Album)
    let coverImageUrl = "";
    if (files["coverImage"]?.[0]) {
      const coverFile = files["coverImage"][0] as MulterS3File;
      coverImageUrl = coverFile.location; // URL B2
    } else if (data.albumId) {
      const album = await Album.findById(data.albumId);
      if (album) coverImageUrl = album.coverImage;
    }

    const genreIds = parseGenreIds(data.genreIds);
    const featuringArtists = parseGenreIds(data.featuringArtistIds);
    const tags = parseTags(data.tags);
    const slug = await generateSafeSlug(Track, data.title);

    // --- C. CREATE RECORD ---
    const track = await Track.create({
      // Basic
      title: data.title,
      slug,
      description: data.description,

      // Relations
      artist: targetArtistId,
      featuringArtists,
      uploader: currentUser._id,
      album: data.albumId ? new Types.ObjectId(data.albumId) : null,
      genres: genreIds,

      // Media (URL B2)
      trackUrl: audioFile.location,
      coverImage: coverImageUrl,

      // Metadata
      trackNumber: Number(data.trackNumber) || 1,
      diskNumber: Number(data.diskNumber) || 1,
      releaseDate: data.releaseDate ? new Date(data.releaseDate) : new Date(),
      isExplicit: String(data.isExplicit) === "true",
      copyright: data.copyright,
      isrc: data.isrc,
      lyrics: data.lyrics,
      tags: tags,

      // Tech Specs
      duration: duration,
      fileSize: audioFile.size,
      format: audioFile.mimetype.split("/")[1] || "mp3",

      // Status
      status: "pending",
      isPublic: String(data.isPublic) === "true",

      playCount: 0,
      likeCount: 0,
    });

    // --- D. UPDATE COUNTERS ---
    try {
      const promises: Promise<any>[] = [];
      promises.push(
        Artist.findByIdAndUpdate(targetArtistId, { $inc: { totalTracks: 1 } })
      );

      if (genreIds.length > 0) {
        promises.push(
          Genre.updateMany(
            { _id: { $in: genreIds } },
            { $inc: { trackCount: 1 } }
          )
        );
      }
      if (data.albumId && Types.ObjectId.isValid(data.albumId)) {
        promises.push(
          Album.findByIdAndUpdate(data.albumId, {
            $inc: { totalTracks: 1, totalDuration: duration },
          })
        );
      }
      await Promise.all(promises);
    } catch (err) {
      console.error("⚠️ Counter update failed:", err);
    }

    // --- E. START QUEUE (Transcoding) ---
    try {
      await addTranscodeJob({
        trackId: track._id.toString(),
        fileUrl: track.trackUrl, // URL B2 gốc
        fileName: track.title,
        duration: duration,
      });
    } catch (error) {
      console.error("❌ Queue Error. Rolling back...", error);

      // Rollback: Xóa file audio trên B2
      if (audioFile.key) await deleteFromB2(audioFile.key);

      // Rollback: Xóa cover nếu vừa upload lên B2
      if (files["coverImage"]?.[0]) {
        const coverFile = files["coverImage"][0] as MulterS3File;
        if (coverFile.key) await deleteFromB2(coverFile.key);
      }

      await Track.findByIdAndDelete(track._id);
      throw new ApiError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Lỗi hệ thống xử lý nhạc"
      );
    }

    return track;
  }

  /**
   * 2. UPDATE TRACK
   */
  async updateTrack(
    trackId: string,
    currentUser: IUser,
    data: UpdateTrackInput,
    files: { [fieldname: string]: Express.Multer.File[] }
  ) {
    const track = await Track.findById(trackId);
    if (!track)
      throw new ApiError(httpStatus.NOT_FOUND, "Không tìm thấy bài hát");

    // Check quyền
    const isOwner = track.uploader.toString() === currentUser._id.toString();
    if (currentUser.role !== "admin" && !isOwner) {
      throw new ApiError(httpStatus.FORBIDDEN, "Không có quyền chỉnh sửa");
    }

    // Snapshot cũ
    const oldAlbumId = track.album?.toString();
    const oldDuration = track.duration || 0;
    const oldGenreIdsStr = track.genres.map((g) => g.toString());

    // --- A. UPDATE INFO ---
    if (data.title) track.title = data.title;
    if (data.description) track.description = data.description;

    // New Fields Update
    if (data.trackNumber) track.trackNumber = Number(data.trackNumber);
    if (data.diskNumber) track.diskNumber = Number(data.diskNumber);
    if (data.releaseDate) track.releaseDate = new Date(data.releaseDate);
    if (data.isExplicit !== undefined)
      track.isExplicit = String(data.isExplicit) === "true";
    if (data.copyright) track.copyright = data.copyright;
    if (data.isrc) track.isrc = data.isrc;
    if (data.lyrics) track.lyrics = data.lyrics;
    if (data.tags) track.tags = parseTags(data.tags);

    if (data.isPublic !== undefined) {
      track.isPublic = String(data.isPublic) === "true";
    }

    const newDuration = data.duration ? Number(data.duration) : oldDuration;
    track.duration = newDuration;

    if (data.featuringArtistIds) {
      track.featuringArtists = parseGenreIds(data.featuringArtistIds);
    }

    // --- B. GENRE SYNC ---
    // --- B. GENRE SYNC (Đã sửa) ---
    if (data.genreIds) {
      const newGenreIds = parseGenreIds(data.genreIds);
      const newGenreIdsStr = newGenreIds.map((id) => id.toString());

      const addedGenres = newGenreIdsStr.filter(
        (id) => !oldGenreIdsStr.includes(id)
      );
      const removedGenres = oldGenreIdsStr.filter(
        (id) => !newGenreIdsStr.includes(id)
      );

      // Tăng count (Không cần check, tăng thoải mái)
      if (addedGenres.length > 0) {
        await Genre.updateMany(
          { _id: { $in: addedGenres } },
          { $inc: { trackCount: 1 } }
        );
      }

      // 🔥 GIẢM COUNT AN TOÀN: Chỉ giảm khi trackCount > 0
      if (removedGenres.length > 0) {
        await Genre.updateMany(
          {
            _id: { $in: removedGenres },
            trackCount: { $gt: 0 }, // <--- THÊM DÒNG NÀY
          },
          { $inc: { trackCount: -1 } }
        );
      }

      track.genres = newGenreIds;
    }

    // --- C. AUDIO FILE CHANGE ---
    const audioFile = files["audio"]?.[0] as MulterS3File;
    if (audioFile) {
      // 1. Xóa file audio gốc cũ (B2)
      const oldAudioKey = this.getB2KeyFromUrl(track.trackUrl);
      if (oldAudioKey) await deleteFromB2(oldAudioKey);

      // 2. Xóa folder HLS cũ (B2) - Folder: hls/<trackId>
      await deleteFolderFromB2(`hls/${track._id}`);

      // 3. Cập nhật thông tin mới
      track.trackUrl = audioFile.location;
      track.status = "pending";
      track.hlsUrl = ""; // Reset HLS
      track.fileSize = audioFile.size;
      track.format = audioFile.mimetype.split("/")[1] || "mp3";

      // 4. Trigger Re-transcode
      addTranscodeJob({
        trackId: track._id.toString(),
        fileUrl: track.trackUrl,
        fileName: track.title,
        duration: newDuration,
      }).catch((err) => console.error("Re-transcode failed", err));
    }

    const coverFile = files["coverImage"]?.[0] as MulterS3File;
    if (coverFile) {
      // Xóa ảnh cũ
      if (track.coverImage) {
        if (track.coverImage.includes("cloudinary")) {
          // Nếu ảnh cũ là Cloudinary -> Xóa Cloudinary
          await deleteFromCloudinary(track.coverImage);
        } else {
          // Nếu ảnh cũ là B2 -> Xóa B2
          const oldCoverKey = this.getB2KeyFromUrl(track.coverImage);
          if (oldCoverKey) await deleteFromB2(oldCoverKey);
        }
      }
      track.coverImage = coverFile.location;
    }

    // --- E. ALBUM SYNC ---
    if (data.albumId !== undefined) {
      const newAlbumId = data.albumId === "" ? null : data.albumId;

      if (newAlbumId !== oldAlbumId) {
        // Rời Album cũ
        if (oldAlbumId) {
          await Album.findByIdAndUpdate(oldAlbumId, {
            $inc: { totalTracks: -1, totalDuration: -oldDuration },
          });
        }
        // Vào Album mới
        if (newAlbumId) {
          await Album.findByIdAndUpdate(newAlbumId, {
            $inc: { totalTracks: 1, totalDuration: newDuration },
          });
          track.album = new Types.ObjectId(newAlbumId);
        } else {
          track.album = null; // Single
        }
      }
      // Album không đổi nhưng Duration thay đổi
      else if (newAlbumId && newDuration !== oldDuration) {
        const diff = newDuration - oldDuration;
        await Album.findByIdAndUpdate(newAlbumId, {
          $inc: { totalDuration: diff },
        });
      }
    }

    await track.save();
    return track;
  }

  /**
   * 3. DELETE TRACK
   */
  async deleteTrack(trackId: string, currentUser: IUser) {
    const track = await Track.findById(trackId);
    if (!track) throw new ApiError(httpStatus.NOT_FOUND, "Not found");

    const isOwner = track.uploader.toString() === currentUser._id.toString();
    if (currentUser.role !== "admin" && !isOwner) {
      throw new ApiError(httpStatus.FORBIDDEN, "Không có quyền xóa");
    }

    // A. Xóa File Audio Gốc (B2)
    const audioKey = this.getB2KeyFromUrl(track.trackUrl);
    if (audioKey) await deleteFromB2(audioKey);

    // B. Xóa Folder HLS (B2) - Quan trọng
    await deleteFolderFromB2(`hls/${track._id}`);

    // C. Xóa Cover Image
    if (track.coverImage) {
      if (track.coverImage.includes("cloudinary")) {
        await deleteFromCloudinary(track.coverImage);
      } else {
        const coverKey = this.getB2KeyFromUrl(track.coverImage);
        if (coverKey) await deleteFromB2(coverKey);
      }
    }

    // D. Decrement Counters
    await Promise.all([
      Artist.findByIdAndUpdate(track.artist, { $inc: { totalTracks: -1 } }),
      Genre.updateMany(
        {
          _id: { $in: track.genres },
          trackCount: { $gt: 0 }, // <--- THÊM DÒNG NÀY
        },
        { $inc: { trackCount: -1 } }
      ),
      track.album
        ? Album.findByIdAndUpdate(track.album, {
            $inc: { totalTracks: -1, totalDuration: -track.duration },
          })
        : Promise.resolve(),
    ]);

    // E. Soft Delete (Theo yêu cầu của bạn là dùng soft delete)
    await Track.findByIdAndUpdate(trackId, { isDeleted: true });

    return true;
  }

  /**
   * 4. GET TRACKS (Advanced Filter)
   */
  async getTracks(filter: TrackFilterInput, currentUser?: IUser) {
    const { page, limit, keyword, artistId, albumId, genreId, status } = filter;
    const skip = (page - 1) * limit;
    const query: any = { isDeleted: false }; // Mặc định không lấy bài đã xóa

    // Logic Public/Private
    if (currentUser?.role !== "admin") {
      query.$or = [
        { isPublic: true, status: "ready" }, // Khách xem Public
        ...(currentUser ? [{ uploader: currentUser._id }] : []), // User xem bài của mình (kể cả pending)
      ];
    }

    if (status) query.status = status;

    if (keyword) {
      // Tìm Title, Slug, Tags
      query.$or = [
        { title: { $regex: keyword, $options: "i" } },
        { slug: { $regex: keyword, $options: "i" } },
        { tags: { $regex: keyword, $options: "i" } },
      ];
    }

    if (artistId) query.artist = artistId;
    if (albumId) query.album = albumId;
    if (genreId) query.genres = genreId;

    const [tracksDocs, total] = await Promise.all([
      Track.find(query)
        .populate("artist", "name avatar slug")
        .populate("album", "title coverImage slug releaseDate")
        .populate("genres", "name slug color")
        .select("-lyrics -description") // Ẩn field nặng khi view list
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .lean(),
      Track.countDocuments(query),
    ]);

    // Check Liked
    const likedSet = new Set<string>();
    if (currentUser) {
      const user = await User.findById(currentUser._id).select("likedTracks");
      user?.likedTracks.forEach((id) => likedSet.add(id.toString()));
    }

    const tracks = tracksDocs.map((track) => ({
      ...track,
      isLiked: likedSet.has(track._id.toString()),
    }));

    return {
      data: tracks,
      meta: {
        totalItems: total,
        page: Number(page),
        pageSize: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  /**
   * 5. GET DETAIL
   */
  async getTrackById(slugOrId: string, userId?: string) {
    const isId = Types.ObjectId.isValid(slugOrId);
    const query = isId ? { _id: slugOrId } : { slug: slugOrId };

    const track = await Track.findOne({ ...query, isDeleted: false })
      .populate("artist", "name avatar slug bio totalFollowers")
      .populate("featuringArtists", "name slug avatar") // Thêm Feat
      .populate("album", "title coverImage releaseYear slug")
      .populate("genres", "name slug color");

    if (!track) throw new ApiError(httpStatus.NOT_FOUND, "Track not found");

    let isLiked = false;
    if (userId) {
      const user = await User.findById(userId).select("likedTracks");
      if (user?.likedTracks.includes(track._id as any)) {
        isLiked = true;
      }
    }

    // Tăng PlayCount (Có thể tách API riêng nếu muốn chính xác hơn)
    // await Track.findByIdAndUpdate(track._id, { $inc: { playCount: 1 } });

    return { ...track.toObject(), isLiked };
  }
  async changeTrackStatus(trackId: string, newStatus: ChangeStatusInput) {
    const track = await Track.findById(trackId);
    if (!track) {
      throw new ApiError(httpStatus.NOT_FOUND, "Track not found");
    }

    track.status = newStatus.status;
    await track.save();
    return track;
  }
  async retryTranscode(trackId: string) {
    // 1. Tìm bài hát
    const track = await Track.findById(trackId);
    if (!track) {
      throw new ApiError(httpStatus.NOT_FOUND, "Không tìm thấy bài hát");
    }

    // 2. Validate
    if (track.status === "processing") {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Bài hát đang được xử lý, vui lòng đợi."
      );
    }

    if (!track.trackUrl) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "Không tìm thấy file gốc. Vui lòng upload lại."
      );
    }

    // 3. Trích xuất file key để worker có thể tải về (nếu cần dùng SDK)
    const fileKey = this.getB2KeyFromUrl(track.trackUrl);

    // 4. CLEANUP: Xóa folder HLS cũ (theo slug structure)
    // Cấu trúc folder: tracks/{slug}/hls/
    const hlsFolderPrefix = `tracks/${track.slug}/hls/`;

    console.log(`🗑️ [Retry] Cleaning up old HLS folder: ${hlsFolderPrefix}`);
    await deleteFolderFromB2(hlsFolderPrefix);

    // 5. Reset trạng thái
    track.status = "pending"; // Dùng 'pending' để thống nhất với create
    track.errorReason = "";
    track.hlsUrl = "";
    await track.save();

    // 6. Add Job
    await audioQueue.add(
      "transcode",
      {
        trackId: track._id.toString(),
        fileKey: fileKey, // Gửi key cho worker
        fileUrl: track.trackUrl, // Gửi cả URL phòng khi worker cần download direct
        slug: track.slug,
        fileName: track.title, // Worker log cho đẹp
      },
      {
        priority: 1, // Ưu tiên
        attempts: 3,
        backoff: 5000,
      }
    );

    return track;
  }
  // ---------------------------------------------------------
  // 🔥 7. BULK UPDATE TRACKS (CORE LOGIC)
  // ---------------------------------------------------------
  async bulkUpdateTracks(
    currentUser: IUser,
    trackIds: string[],
    updates: BulkUpdateTrackInput["updates"]
  ) {
    // 1. Permission Check: Đảm bảo user sở hữu tất cả các bài hát này (nếu không phải Admin)
    // Nếu là Admin thì bỏ qua check này để có quyền sửa toàn hệ thống
    if (currentUser.role !== "admin") {
      const count = await Track.countDocuments({
        _id: { $in: trackIds },
        uploader: currentUser._id,
      });

      // Nếu số lượng tìm thấy không khớp với số lượng ID gửi lên -> Có bài không thuộc quyền sở hữu
      if (count !== trackIds.length) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "Bạn không có quyền chỉnh sửa một số bài hát trong danh sách đã chọn."
        );
      }
    }

    // 2. Logic Update Album Counter (Phức tạp nhất: Cần giảm count album cũ, tăng count album mới)
    // Chỉ chạy logic này khi người dùng thực sự muốn đổi Album (albumId !== undefined)
    if (updates.albumId !== undefined) {
      // a. Tìm các bài hát trong danh sách đang có Album để giảm counter cũ
      const tracksWithAlbum = await Track.find({
        _id: { $in: trackIds },
        album: { $ne: null },
      }).select("album duration");

      // b. Gom nhóm theo Album ID cũ để trừ 1 lần cho tối ưu DB (Batch Update)
      const albumStats: Record<string, { count: number; duration: number }> =
        {};

      tracksWithAlbum.forEach((t) => {
        const aId = t.album!.toString();
        if (!albumStats[aId]) albumStats[aId] = { count: 0, duration: 0 };
        albumStats[aId].count++;
        albumStats[aId].duration += t.duration || 0;
      });

      // c. Thực hiện trừ Counter ở các Album cũ (Dùng Promise.all cho nhanh)
      const decreasePromises = Object.keys(albumStats).map((aId) =>
        Album.findByIdAndUpdate(aId, {
          $inc: {
            totalTracks: -albumStats[aId].count,
            totalDuration: -albumStats[aId].duration,
          },
        })
      );
      await Promise.all(decreasePromises);

      // d. Cộng Counter cho Album MỚI (nếu không phải là gỡ album - tức là updates.albumId có giá trị)
      if (updates.albumId) {
        // Lấy tổng duration của TẤT CẢ track được chọn (kể cả track chưa có album trước đó)
        const allSelectedTracks = await Track.find({
          _id: { $in: trackIds },
        }).select("duration");

        const totalDuration = allSelectedTracks.reduce(
          (sum, t) => sum + (t.duration || 0),
          0
        );

        await Album.findByIdAndUpdate(updates.albumId, {
          $inc: {
            totalTracks: trackIds.length,
            totalDuration: totalDuration,
          },
        });
      }
    }

    // 3. Logic Update Genre Counter (Tương tự Album nhưng đơn giản hơn chút vì quan hệ N-N)
    // Nếu thay đổi Genre -> Phải giảm counter ở genre cũ và tăng ở genre mới
    if (updates.genreIds) {
      // Lấy danh sách Genre cũ của từng bài để trừ count
      const tracks = await Track.find({ _id: { $in: trackIds } }).select(
        "genres"
      );

      const genreStatsToRemove: Record<string, number> = {};
      tracks.forEach((t) => {
        t.genres.forEach((gId) => {
          const id = gId.toString();
          genreStatsToRemove[id] = (genreStatsToRemove[id] || 0) + 1;
        });
      });

      // Trừ Counter cũ
      await Promise.all(
        Object.keys(genreStatsToRemove).map((gId) =>
          Genre.updateOne(
            // Dùng updateOne để custom filter
            { _id: gId, trackCount: { $gte: genreStatsToRemove[gId] } }, // Chỉ trừ nếu số hiện tại >= số cần trừ
            { $inc: { trackCount: -genreStatsToRemove[gId] } }
          )
        )
      );

      // Cộng Counter mới
      const newGenreIds = parseGenreIds(updates.genreIds);
      await Genre.updateMany(
        { _id: { $in: newGenreIds } },
        { $inc: { trackCount: trackIds.length } } // Mỗi genre mới sẽ được cộng thêm số lượng bài hát
      );
    }

    // 4. Chuẩn bị payload update cho MongoDB
    const updatePayload: any = {};

    if (updates.albumId !== undefined) {
      updatePayload.album = updates.albumId || null; // Nếu string rỗng -> set null (Gỡ album)
    }

    if (updates.genreIds) {
      updatePayload.genres = parseGenreIds(updates.genreIds);
    }

    if (updates.tags) {
      updatePayload.tags = parseTags(updates.tags);
    }

    if (updates.isPublic !== undefined) {
      updatePayload.isPublic = updates.isPublic;
    }

    if (updates.status) {
      updatePayload.status = updates.status;
    }

    // 5. Execute Update Many
    // updateMany của Mongoose trả về { matchedCount, modifiedCount, ... }
    const result = await Track.updateMany(
      { _id: { $in: trackIds } },
      { $set: updatePayload }
    );

    return result;
  }
}

export default new TrackService();
