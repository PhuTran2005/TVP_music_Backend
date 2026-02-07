import PlayLog from "../models/PlayLog";
import Track from "../models/Track"; // 🔥 Import Track để query fallback
import redisClient from "../config/redis";

const CACHE_KEY = "chart:live:top100";
const CACHE_TTL = 30;

export const getRealtimeChart = async () => {
  // 1. Lấy từ Redis (Fast Path)
  try {
    const cached = await redisClient.get(CACHE_KEY);
    if (cached) return JSON.parse(cached);
  } catch (e) {
    /* ignore */
  }
  const now = new Date();
  const startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  // Đây là mảng các bài có người nghe thật trong 24h qua
  const realtimeTracks = await PlayLog.aggregate([
    { $match: { listenedAt: { $gte: startTime } } },
    { $group: { _id: "$trackId", score: { $sum: 1 } } },
    { $sort: { score: -1 } },
    { $limit: 100 },
    // Lookup Track
    {
      $lookup: {
        from: "tracks",
        localField: "_id",
        foreignField: "_id",
        as: "track",
      },
    },
    { $unwind: "$track" },
    // Lookup Artist
    {
      $lookup: {
        from: "artists",
        localField: "track.artist",
        foreignField: "_id",
        as: "artist",
      },
    },
    { $unwind: { path: "$artist", preserveNullAndEmptyArrays: true } },
    // Format giống cấu trúc chung
    // ... các đoạn code trước giữ nguyên

    // B6: Format Output chuẩn
    {
      $project: {
        _id: "$track._id",
        title: "$track.title",
        slug: "$track.slug",
        duration: "$track.duration", // Lấy thêm duration
        album: "$track.album", // Lấy thêm album
        coverImage: "$track.coverImage",
        fileUrl: "$track.hlsUrl", // Ưu tiên HLS, hoặc track.fileUrl tùy model
        featuringArtists: "$track.featuringArtists",

        // 🔥 FIX QUAN TRỌNG: Lấy từ field "artist" đã lookup, không phải trong "track"
        artist: {
          name: "$artist.name",
          _id: "$artist._id",
          avatar: "$artist.avatar", // Lấy thêm avatar nếu cần
        },

        score: 1, // Lấy biến score từ stage $group
      },
    },

    // ... các đoạn code sau giữ nguyên
  ]);

  // 3. LOGIC FALLBACK (Lấp đầy nếu thiếu)
  let finalTracks = [...realtimeTracks];

  if (finalTracks.length < 100) {
    const needed = 100 - finalTracks.length;
    // Lấy danh sách ID đã có để loại trừ
    const existingIds = finalTracks.map((t) => t._id);

    // Query lấy thêm các bài Hot nhất toàn thời gian (hoặc mới nhất)
    const fallbackTracks = await Track.find({
      _id: { $nin: existingIds }, // Không lấy trùng bài đã có
      isDeleted: false,
      isPublic: true, // Chỉ lấy bài công khai
    })
      .sort({ playCount: -1 }) // 🔥 Ưu tiên bài nhiều view nhất từ trước tới nay
      // .sort({ createdAt: -1 }) // Hoặc ưu tiên bài mới nhất (tùy bạn chọn)
      .limit(needed)
      .populate("artist", "name") // Populate artist lấy name
      .lean();

    // Map dữ liệu fallback cho khớp cấu trúc với realtimeTracks
    const formattedFallback = fallbackTracks.map((t: any) => ({
      _id: t._id,
      title: t.title,
      slug: t.slug,
      duration: t.duration,
      album: t.album,
      coverImage: t.coverImage,
      fileUrl: t.hlsUrl || t.fileUrl,
      featuringArtists: t.featuringArtists,
      artist: { name: t.artist?.name, _id: t.artist?._id },
      score: 0, // 🔥 Score 0 để biết đây là bài "độn" vào
    }));

    // Gộp lại
    finalTracks = [...finalTracks, ...formattedFallback];
  }
  const top3Ids = finalTracks.slice(0, 3).map((t) => t._id);
  const chartData = await getChartDataForTop3(top3Ids, startTime);
  const responseData = {
    items: finalTracks, // Danh sách bài hát
    chart: chartData, // Dữ liệu để vẽ biểu đồ
  };
  // 4. Set Cache
  redisClient
    .setex(CACHE_KEY, CACHE_TTL, JSON.stringify(finalTracks))
    .catch((err) => console.error("Redis Cache Error", err));

  return responseData;
};
/**
 * Helper: Tính lượt nghe theo giờ cho Top 3
 * Output: [{ time: "14:00", top1: 10, top2: 5, top3: 2 }, ...]
 */
const getChartDataForTop3 = async (top3Ids: any[], startTime: Date) => {
  if (top3Ids.length === 0) return [];

  // 1. Aggregate gom nhóm theo Giờ và TrackID
  const rawChart = await PlayLog.aggregate([
    {
      $match: {
        trackId: { $in: top3Ids }, // Chỉ lấy log của Top 3
        listenedAt: { $gte: startTime },
      },
    },
    {
      $project: {
        trackId: 1,
        // Lấy giờ (0-23) theo múi giờ Việt Nam (+7)
        hour: { $hour: { date: "$listenedAt", timezone: "+07:00" } },
      },
    },
    {
      $group: {
        _id: { trackId: "$trackId", hour: "$hour" },
        count: { $sum: 1 },
      },
    },
  ]);

  // 2. Map dữ liệu thô sang format Frontend cần
  // Tạo khung 24 giờ qua
  const chartPoints = [];
  const nowHour = new Date().getHours();

  for (let i = 0; i < 24; i++) {
    // Tính giờ quá khứ: Ví dụ bây giờ 10h -> lùi lại: 9h, 8h...
    // i=0 là 24h trước, i=23 là giờ hiện tại (để vẽ từ trái qua phải)
    const targetHour = (nowHour - (23 - i) + 24) % 24;

    const point: any = { time: `${targetHour}:00` };

    // Tìm score của từng track trong Top 3 tại giờ này
    top3Ids.forEach((id, index) => {
      const found = rawChart.find(
        (item) =>
          item._id.trackId.toString() === id.toString() &&
          item._id.hour === targetHour
      );
      // Tích lũy điểm (Accumulate) hay điểm từng giờ (Per Hour)?
      // ZingMP3 thường hiển thị "Lượt nghe tại thời điểm đó" -> Dùng count
      // Nếu muốn hiển thị "Tổng tích lũy" -> Cần cộng dồn
      point[`top${index + 1}`] = found ? found.count : 0;
    });

    chartPoints.push(point);
  }

  return chartPoints;
};
