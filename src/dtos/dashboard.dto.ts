// --- 1. TYPES & INTERFACES (Định nghĩa dữ liệu trả về) ---
export interface ChartData {
  date: string;
  value: number;
}

export interface StatItem {
  value: number;
  growth: number;
}

export interface DashboardData {
  overview: {
    users: StatItem;
    tracks: StatItem;
    albums: StatItem;
    plays: StatItem;
  };
  charts: {
    userGrowth: ChartData[];
    trackGrowth: ChartData[];
  };
  topLists: {
    topTracks: any[];
    topArtists: any[];
  };
}
