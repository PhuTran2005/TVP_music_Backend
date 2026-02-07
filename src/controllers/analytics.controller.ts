import { Request, Response } from "express";
import analyticsService from "../services/analytics.service";
import { startViewSyncJob } from "../cron/sync-views";

class AnalyticsController {
  /**
   * [GET] /api/analytics/realtime
   * Lấy số liệu thống kê hiện tại (snapshot)
   */
  async getRealtimeStats(req: Request, res: Response) {
    try {
      // Gọi service lấy data từ Redis
      const stats = await analyticsService.getStats();

      return res.status(200).json({
        success: true,
        data: stats, // { activeUsers, nowListening, trending }
      });
    } catch (error) {
      console.error("Analytics Controller Error:", error);
      return res.status(500).json({
        success: false,
        message: "Internal Server Error",
      });
    }
  }

  /**
   * [POST] /api/analytics/sync-now
   * (Optional) API cho Admin bấm nút "Sync Ngay" thủ công
   * Thay vì đợi Cronjob 5 phút
   */
  async forceSyncViews(req: Request, res: Response) {
    try {
      // Trigger logic sync thủ công (bạn cần tách hàm logic ra khỏi cron schedule một chút để gọi được ở đây)
      // Ở đây ví dụ gọi hàm flushData hoặc logic sync tương đương
      // await analyticsService.forceFlush(); // Giả sử bạn public hàm này

      return res.status(200).json({
        success: true,
        message: "Sync process triggered successfully",
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: "Sync failed" });
    }
  }
}

export default new AnalyticsController();
