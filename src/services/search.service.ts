import redisClient from "../config/redis";
import Album from "../models/Album";
import Artist from "../models/Artist";
import Playlist from "../models/Playlist";
import Track from "../models/Track";

const SEARCH_CACHE_TTL = 300;

class SearchService {
  // --- HELPER: FALLBACK SEARCH ---
  // Hàm này sẽ thử Atlas Search trước, nếu lỗi thì dùng Regex thường
  private async searchCollection(
    Model: any,
    keyword: string,
    limit: number,
    type: "track" | "artist" | "album"
  ) {
    const regex = new RegExp(keyword, "i"); // Regex chuẩn bị sẵn

    try {
      // 1. Thử dùng ATLAS SEARCH ($search)
      const pipeline: any[] = [
        {
          $search: {
            index: "default",
            text: {
              query: keyword,
              path: type === "track" || type === "album" ? "title" : "name",
              fuzzy: { maxEdits: 2 },
            },
          },
        },
        { $limit: limit },
      ];

      // Thêm lookup tùy theo type
      if (type === "track") {
        pipeline.push(
          {
            $lookup: {
              from: "artists",
              localField: "artist",
              foreignField: "_id",
              as: "artistData",
            },
          },
          { $unwind: "$artistData" },
          {
            $project: {
              title: 1,
              coverImage: 1,
              duration: 1,
              slug: 1,
              plays: 1,
              artist: { name: "$artistData.name", slug: "$artistData.slug" },
            },
          }
        );
      } else if (type === "artist") {
        pipeline.push({
          $project: { name: 1, avatar: 1, slug: 1, totalFollowers: 1 },
        });
      } else if (type === "album") {
        pipeline.push(
          {
            $lookup: {
              from: "artists",
              localField: "artist",
              foreignField: "_id",
              as: "artistData",
            },
          },
          {
            $unwind: { path: "$artistData", preserveNullAndEmptyArrays: true },
          },
          {
            $project: {
              title: 1,
              coverImage: 1,
              year: 1,
              slug: 1,
              artist: { name: "$artistData.name" },
            },
          }
        );
      }

      return await Model.aggregate(pipeline);
    } catch (error) {
      // 2. NẾU LỖI (Do Local DB hoặc chưa tạo Index) -> DÙNG REGEX
      console.error(`🔴 ATLAS ERROR DETAILS [${type}]:`, error);

      // 2. NẾU LỖI -> DÙNG REGEX
      console.warn(
        `⚠️ Atlas Search failed for ${type}, falling back to Regex.`
      );
      console.warn(
        `⚠️ Atlas Search failed for ${type}, falling back to Regex.`
      );

      if (type === "track") {
        return await Model.find({ title: regex, isPublic: true })
          .select("title coverImage duration slug plays artist")
          .populate("artist", "name slug")
          .sort({ plays: -1 })
          .limit(limit)
          .lean();
      } else if (type === "artist") {
        return await Model.find({ name: regex })
          .select("name avatar slug totalFollowers")
          .sort({ totalFollowers: -1 })
          .limit(limit)
          .lean();
      } else if (type === "album") {
        return await Model.find({ title: regex, isPublic: true })
          .select("title coverImage year slug artist")
          .populate("artist", "name")
          .limit(limit)
          .lean();
      }
      return [];
    }
  }

  // --- MAIN FUNCTION ---
  searchEverything = async (keyword: string, limit: number = 5) => {
    console.log("Search keyword:", keyword, "Limit per type:", limit);
    limit = Number(limit) || 5;
    const cacheKey = `search:${keyword.toLowerCase()}:${limit}`;

    // 1. Redis Cache
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (err) {
      console.error("Redis error:", err);
    }

    const regex = new RegExp(keyword, "i"); // Dùng cho Playlist (không cần Atlas)

    // 2. Run Parallel Queries
    const [tracks, artists, albums, playlists] = await Promise.all([
      this.searchCollection(Track, keyword, limit, "track"),
      this.searchCollection(Artist, keyword, limit, "artist"),
      this.searchCollection(Album, keyword, limit, "album"),

      // Playlist dùng Regex thường luôn cho nhẹ
      Playlist.find({ title: regex, isPublic: true })
        .select("title coverImage user slug")
        .populate("user", "fullName")
        .limit(limit)
        .lean(),
    ]);

    // 3. Logic Top Result
    let topResult = null;
    const exactArtist = artists.find(
      (a: any) => a.name.toLowerCase() === keyword.toLowerCase()
    );

    if (exactArtist) {
      topResult = { type: "artist", ...exactArtist };
    } else if (tracks.length > 0) {
      topResult = { type: "track", ...tracks[0] };
    } else if (artists.length > 0) {
      topResult = { type: "artist", ...artists[0] };
    }

    const result = { topResult, tracks, artists, albums, playlists };

    // 4. Set Cache
    redisClient
      .setex(cacheKey, SEARCH_CACHE_TTL, JSON.stringify(result))
      .catch((err) => console.error("Redis set error:", err));

    return result;
  };
}

export default new SearchService();
