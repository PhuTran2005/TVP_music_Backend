import redis from "../config/redis";
import PlayLog from "../models/PlayLog";
import Track from "../models/Track";
import geoip from "geoip-lite";
interface LogItem {
  trackId: string;
  userId?: string;
  ip?: string;
  timestamp: Date;
}
class AnalyticsService {
  // --- BỘ NHỚ ĐỆM (RAM) ---
  private viewBuffer: Map<string, number> = new Map();
  private logBuffer: LogItem[] = []; // Log chi tiết cho BXH
  private heartbeatBuffer: Map<string, string> = new Map();
  private geoBuffer: Map<string, number> = new Map();

  private readonly FLUSH_INTERVAL = 10000; // 10 giây
  private readonly USER_TIMEOUT = 60000; // 60 giây

  constructor() {
    setInterval(() => this.flushData(), this.FLUSH_INTERVAL);
  }

  /**
   * 1. TRACK VIEW
   * 🔥 FIX: Kiểm tra trackId hợp lệ ngay từ đầu vào
   */
  trackPlay(trackId: string, userId?: string, ip?: string) {
    if (!trackId || trackId === "undefined") return;

    // A. Buffer View Tổng (Cho hiển thị số view tĩnh)
    const current = this.viewBuffer.get(trackId) || 0;
    this.viewBuffer.set(trackId, current + 1);

    // B. Buffer Log BXH (Cho Chart Service tính toán)
    this.logBuffer.push({
      trackId,
      userId: userId !== "undefined" ? userId : undefined,
      ip: ip || "unknown",
      timestamp: new Date(),
    });
  }

  /**
   * 2. TRACK USER ACTIVITY
   * 🔥 FIX: Kiểm tra userId và trackId hợp lệ
   */
  pingUserActivity(userId: string, trackId: string) {
    // 1. Validate UserId: Phải có giá trị và không phải chuỗi "undefined"
    if (!userId || userId === "undefined") return;

    // 2. Validate TrackId: Nếu trackId rỗng (đang lướt dạo), ta vẫn ghi nhận user online
    // Nhưng nếu trackId là "undefined" (lỗi code) thì coi như rỗng
    const validTrackId = trackId && trackId !== "undefined" ? trackId : "";

    this.heartbeatBuffer.set(userId, validTrackId);
  }

  /**
   * 3. TRACK LOCATION
   */
  trackUserLocation(ip: string) {
    const lookupIp = ip === "::1" || ip === "127.0.0.1" ? "113.161.73.50" : ip;
    const geo = geoip.lookup(lookupIp);
    if (geo && geo.country) {
      const current = this.geoBuffer.get(geo.country) || 0;
      this.geoBuffer.set(geo.country, current + 1);
    }
  }

  /**
   * 4. FLUSH DATA
   */
  private async flushData() {
    if (
      this.viewBuffer.size === 0 &&
      this.heartbeatBuffer.size === 0 &&
      this.logBuffer.length === 0 &&
      this.geoBuffer.size === 0
    )
      return;

    const pipeline = redis.pipeline();
    const now = Date.now();
    const currentHourKey = `trending:${new Date().toISOString().slice(0, 13)}`;

    // --- A. TỐI ƯU VIEW UPDATE (BULK WRITE MONGODB) ---
    // Thay vì forEach gọi await update từng cái -> Gom lại thành 1 cục
    const trackBulkOps: any[] = [];

    this.viewBuffer.forEach((count, trackId) => {
      // 1. Redis Stats
      pipeline.incrby(`track:views:${trackId}`, count);
      pipeline.zincrby(currentHourKey, count, trackId);

      // 2. Prepare MongoDB Bulk Op
      trackBulkOps.push({
        updateOne: {
          filter: { _id: trackId },
          update: { $inc: { playCount: count, totalPlays: count } },
        },
      });
    });
    pipeline.expire(currentHourKey, 7200);

    // Thực thi Bulk Write (Nhanh gấp N lần so với loop update)
    if (trackBulkOps.length > 0) {
      Track.bulkWrite(trackBulkOps).catch((err) =>
        console.error("❌ Bulk View Update Error:", err)
      );
    }

    // --- B. XỬ LÝ LOG BXH (INSERT MANY) ---
    if (this.logBuffer.length > 0) {
      // Copy và reset buffer ngay lập tức để tránh race condition
      const logsToInsert = [...this.logBuffer];
      this.logBuffer = [];

      PlayLog.insertMany(
        logsToInsert.map((log) => ({
          trackId: log.trackId,
          userId: log.userId,
          listenedAt: log.timestamp,
          ip: log.ip,
          source: "web",
        }))
      ).catch((err) => console.error("❌ Log Flush Error:", err));
    }
    // B. XỬ LÝ USER ONLINE
    if (this.heartbeatBuffer.size > 0) {
      this.heartbeatBuffer.forEach((trackId, userId) => {
        pipeline.zadd("online_users", now, userId);

        // Chỉ lưu current_track nếu có trackId thực sự
        if (trackId && trackId.length > 0) {
          pipeline.set(`user:current_track:${userId}`, trackId, "EX", 120);
          pipeline.zincrby("now_listening", 1, trackId);
        }
      });
    }

    // C. XỬ LÝ GEO
    if (this.geoBuffer.size > 0) {
      this.geoBuffer.forEach((count, countryCode) => {
        pipeline.zincrby("analytics:geo:countries", count, countryCode);
      });
    }

    // D. CLEANUP
    pipeline.zremrangebyscore("online_users", "-inf", now - this.USER_TIMEOUT);
    pipeline.expire("now_listening", 60);

    try {
      await pipeline.exec();
      this.viewBuffer.clear();
      this.heartbeatBuffer.clear();
      this.geoBuffer.clear();
    } catch (error) {
      console.error("❌ Analytics Flush Error:", error);
    }
  }

  /**
   * 5. GET STATS
   */
  async getStats() {
    const pipeline = redis.pipeline();
    const currentHourKey = `trending:${new Date().toISOString().slice(0, 13)}`;

    pipeline.zcard("online_users");
    pipeline.zrevrange("now_listening", 0, 4, "WITHSCORES");
    pipeline.zrevrange(currentHourKey, 0, 4, "WITHSCORES");
    pipeline.zrevrange("analytics:geo:countries", 0, -1, "WITHSCORES");

    const results = await pipeline.exec();

    const activeUsers = (results?.[0]?.[1] as number) || 0;
    const rawNowListening = results?.[1]?.[1] as string[];
    const rawTrending = results?.[2]?.[1] as string[];
    const rawGeo = results?.[3]?.[1] as string[];

    return {
      activeUsers,
      nowListening: await this.populateTracks(rawNowListening),
      trending: await this.populateTracks(rawTrending),
      geoData: this.parseGeoData(rawGeo),
    };
  }

  private parseGeoData(list: string[]) {
    if (!list || list.length === 0) return [];
    const result = [];
    const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

    for (let i = 0; i < list.length; i += 2) {
      const code = list[i];
      const count = parseInt(list[i + 1]);
      let name = code;
      try {
        name = regionNames.of(code) || code;
      } catch (e) {}
      result.push({ id: code, name: name, value: count });
    }
    return result;
  }

  /**
   * 🔥 FIX QUAN TRỌNG NHẤT: POPULATE TRACKS
   * Lọc bỏ mọi ID rác trước khi query MongoDB để tránh CastError
   */
  private async populateTracks(redisList: string[]) {
    if (!redisList || redisList.length === 0) return [];

    const trackIds: string[] = [];
    const scoreMap = new Map<string, number>();

    for (let i = 0; i < redisList.length; i += 2) {
      const id = redisList[i];
      const score = parseInt(redisList[i + 1]);

      // 🔥 CHỈ CHẤP NHẬN ID LÀ MONGODB OBJECTID (24 ký tự)
      // Loại bỏ: "", "undefined", "null", id rác...
      if (id && id.length === 24 && /^[0-9a-fA-F]{24}$/.test(id)) {
        trackIds.push(id);
        scoreMap.set(id, score);
      }
    }

    if (trackIds.length === 0) return [];

    try {
      const tracks = await Track.find({ _id: { $in: trackIds } })
        .select("title artist coverImage")
        .populate("artist", "name")
        .lean();

      return tracks
        .map((track: any) => ({
          track,
          score: scoreMap.get(track._id.toString()) || 0,
        }))
        .sort((a, b) => b.score - a.score);
    } catch (error) {
      console.error("⚠️ Error populateTracks:", error);
      return [];
    }
  }
}

export default new AnalyticsService();
