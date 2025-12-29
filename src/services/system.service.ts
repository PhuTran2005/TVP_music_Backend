import Genre from "../models/Genre";
import Artist from "../models/Artist";
import Album from "../models/Album";
import Track from "../models/Track";
import { Types } from "mongoose";

class SystemService {
  /**
   * 1. SYNC GENRE STATS (TrackCount, AlbumCount, ArtistCount)
   */
  async syncGenreStats() {
    console.time("Sync Genre Stats");

    // A. Tính toán số liệu thực tế từ các bảng liên quan
    const [trackAgg, albumAgg, artistAgg] = await Promise.all([
      // Đếm track theo genre
      Track.aggregate([
        { $match: { status: "ready", isDeleted: false } },
        { $unwind: "$genres" },
        { $group: { _id: "$genres", count: { $sum: 1 } } },
      ]),
      // Đếm album theo genre
      Album.aggregate([
        { $unwind: "$genres" },
        { $group: { _id: "$genres", count: { $sum: 1 } } },
      ]),
      // Đếm artist theo genre
      Artist.aggregate([
        { $unwind: "$genres" },
        { $group: { _id: "$genres", count: { $sum: 1 } } },
      ]),
    ]);

    // B. Chuyển đổi sang Map để tra cứu nhanh
    const trackMap = new Map(trackAgg.map((i) => [i._id.toString(), i.count]));
    const albumMap = new Map(albumAgg.map((i) => [i._id.toString(), i.count]));
    const artistMap = new Map(
      artistAgg.map((i) => [i._id.toString(), i.count])
    );

    // C. Lấy tất cả Genre và chuẩn bị Bulk Update
    const allGenres = await Genre.find().select("_id");
    const bulkOps = allGenres.map((genre) => {
      const id = genre._id.toString();
      return {
        updateOne: {
          filter: { _id: genre._id },
          update: {
            $set: {
              trackCount: trackMap.get(id) || 0,
              albumCount: albumMap.get(id) || 0,
              artistCount: artistMap.get(id) || 0,
            },
          },
        },
      };
    });

    // D. Thực thi (Chia nhỏ batch nếu quá lớn, nhưng <10k records thì bulkWrite ok)
    if (bulkOps.length > 0) {
      await Genre.bulkWrite(bulkOps);
    }

    console.timeEnd("Sync Genre Stats");
    return { syncedGenres: bulkOps.length };
  }

  /**
   * 2. SYNC ARTIST STATS (TotalTracks, TotalAlbums, TotalFollowers - Optional)
   */
  async syncArtistStats() {
    console.time("Sync Artist Stats");

    // A. Tính toán
    const [trackAgg, albumAgg] = await Promise.all([
      Track.aggregate([
        { $match: { status: "ready", isDeleted: false } },
        { $group: { _id: "$artist", count: { $sum: 1 } } },
      ]),
      Album.aggregate([{ $group: { _id: "$artist", count: { $sum: 1 } } }]),
    ]);

    const trackMap = new Map(trackAgg.map((i) => [i._id.toString(), i.count]));
    const albumMap = new Map(albumAgg.map((i) => [i._id.toString(), i.count]));

    // B. Bulk Write
    const allArtists = await Artist.find().select("_id");
    const bulkOps = allArtists.map((artist) => {
      const id = artist._id.toString();
      return {
        updateOne: {
          filter: { _id: artist._id },
          update: {
            $set: {
              totalTracks: trackMap.get(id) || 0,
              totalAlbums: albumMap.get(id) || 0,
            },
          },
        },
      };
    });

    if (bulkOps.length > 0) {
      await Artist.bulkWrite(bulkOps);
    }

    console.timeEnd("Sync Artist Stats");
    return { syncedArtists: bulkOps.length };
  }

  /**
   * 3. SYNC ALBUM STATS (TotalTracks, TotalDuration)
   */
  async syncAlbumStats() {
    console.time("Sync Album Stats");

    const agg = await Track.aggregate([
      { $match: { status: "ready", isDeleted: false, album: { $ne: null } } },
      {
        $group: {
          _id: "$album",
          count: { $sum: 1 },
          duration: { $sum: "$duration" },
        },
      },
    ]);

    const statsMap = new Map(agg.map((i) => [i._id.toString(), i]));

    const allAlbums = await Album.find().select("_id");
    const bulkOps = allAlbums.map((album) => {
      const id = album._id.toString();
      const stats = statsMap.get(id);
      return {
        updateOne: {
          filter: { _id: album._id },
          update: {
            $set: {
              totalTracks: stats?.count || 0,
              totalDuration: stats?.duration || 0,
            },
          },
        },
      };
    });

    if (bulkOps.length > 0) {
      await Album.bulkWrite(bulkOps);
    }

    console.timeEnd("Sync Album Stats");
    return { syncedAlbums: bulkOps.length };
  }

  /**
   * 4. MAIN TRIGGER (Chạy tất cả)
   */
  async syncAll() {
    const r1 = await this.syncGenreStats();
    const r2 = await this.syncArtistStats();
    const r3 = await this.syncAlbumStats();
    return { ...r1, ...r2, ...r3 };
  }
}

export default new SystemService();
