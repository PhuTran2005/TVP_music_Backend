import { subDays } from "date-fns";
import redisClient from "../config/redis";
import User from "../models/User";
import Track from "../models/Track";
import Album from "../models/Album";
import Artist from "../models/Artist"; // Đảm bảo đã import model Artist
import { DashboardData } from "../dtos/dashboard.dto";
import { calculateGrowth, fillMissingDates } from "../utils/helper";

const CACHE_TTL = 600; // Cache 10 phút (600 giây)

// --- 3. MAIN SERVICE ---

export const getDashboardData = async (
  range: "7d" | "30d" | "90d"
): Promise<DashboardData> => {
  const cacheKey = `dashboard:analytics:${range}`;

  // A. Check Redis Cache
  try {
    const cachedData = await redisClient.get(cacheKey);
    if (cachedData) {
      console.log("🚀 Cache Hit: Dashboard Data");
      return JSON.parse(cachedData);
    }
  } catch (err) {
    console.error("Redis Error (Ignoring):", err);
    // Nếu Redis lỗi, không crash app mà tiếp tục query DB
  }

  // B. Query Database (Cache Miss)
  console.log("⚠️ Cache Miss: Aggregating Dashboard Data...");

  const days = range === "30d" ? 30 : range === "90d" ? 90 : 7;
  const today = new Date();
  const startDate = subDays(today, days);

  // Chạy song song tất cả các query để tối ưu thời gian phản hồi (Parallel Execution)
  const [
    // 1. Current Counts (Tổng hiện tại)
    totalUsers,
    totalTracks,
    totalAlbums,
    totalPlaysAgg,

    // 2. Previous Counts (Snapshot quá khứ để tính growth)
    prevTotalUsers,
    prevTotalTracks,
    prevTotalPlaysAgg,

    // 3. Charts Data (Biểu đồ)
    userGrowthAgg,
    trackGrowthAgg,

    // 4. Top Lists
    topTracks,
    topArtistsAgg,
  ] = await Promise.all([
    // --- Current Totals ---
    User.countDocuments(),
    Track.countDocuments(),
    Album.countDocuments(),
    Track.aggregate([{ $group: { _id: null, total: { $sum: "$plays" } } }]),

    // --- Previous Totals (Snapshot tại thời điểm startDate) ---
    User.countDocuments({ createdAt: { $lt: startDate } }),
    Track.countDocuments({ createdAt: { $lt: startDate } }),
    // Lưu ý: Tính plays trong quá khứ chỉ là ước lượng dựa trên bài hát cũ
    // Thực tế cần bảng PlayLogs riêng để chính xác, nhưng ở đây dùng Track created date làm proxy
    Track.aggregate([
      { $match: { createdAt: { $lt: startDate } } },
      { $group: { _id: null, total: { $sum: "$plays" } } },
    ]),

    // --- Chart: User Registration Trend ---
    User.aggregate([
      { $match: { createdAt: { $gte: startDate, $lte: today } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),

    // --- Chart: Track Upload Trend ---
    Track.aggregate([
      { $match: { createdAt: { $gte: startDate, $lte: today } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),

    // --- Top 5 Tracks ---
    Track.find()
      .sort({ plays: -1 })
      .limit(5)
      .select("title coverImage plays artist")
      .populate("artist", "name avatar"),

    // --- Top 5 Artists (Dựa trên tổng plays của các bài hát họ sở hữu) ---
    Track.aggregate([
      { $group: { _id: "$artist", totalPlays: { $sum: "$plays" } } }, // Gom nhóm theo Artist ID và cộng tổng plays
      { $sort: { totalPlays: -1 } }, // Sắp xếp giảm dần
      { $limit: 5 }, // Lấy top 5
      {
        $lookup: {
          // Join với bảng Artists để lấy tên và ảnh
          from: "artists", // Tên collection trong MongoDB (thường là số nhiều, viết thường)
          localField: "_id",
          foreignField: "_id",
          as: "artistInfo",
        },
      },
      { $unwind: "$artistInfo" }, // Gỡ mảng
      {
        $project: {
          // Chỉ lấy trường cần thiết
          _id: "$artistInfo._id",
          name: "$artistInfo.name",
          avatar: "$artistInfo.avatar",
          totalPlays: 1,
        },
      },
    ]),
  ]);

  // Xử lý số liệu Plays (vì Aggregation trả về mảng)
  const totalPlays = totalPlaysAgg[0]?.total || 0;
  const prevTotalPlays = prevTotalPlaysAgg[0]?.total || 0;

  // Cấu trúc dữ liệu trả về
  const result: DashboardData = {
    overview: {
      users: {
        value: totalUsers,
        growth: calculateGrowth(totalUsers, prevTotalUsers),
      },
      tracks: {
        value: totalTracks,
        growth: calculateGrowth(totalTracks, prevTotalTracks),
      },
      albums: {
        value: totalAlbums,
        growth: 0, // Album thường ít biến động, có thể bỏ qua growth hoặc tính tương tự
      },
      plays: {
        value: totalPlays,
        growth: calculateGrowth(totalPlays, prevTotalPlays),
      },
    },
    charts: {
      userGrowth: fillMissingDates(userGrowthAgg, days),
      trackGrowth: fillMissingDates(trackGrowthAgg, days),
    },
    topLists: {
      topTracks,
      topArtists: topArtistsAgg,
    },
  };

  // C. Save to Redis Cache (TTL 10 mins)
  try {
    // Dùng setEx (nếu dùng ioredis/node-redis wrapper)
    await redisClient.setex(cacheKey, CACHE_TTL, JSON.stringify(result));
  } catch (err) {
    console.error("Redis Set Error:", err);
  }

  return result;
};
