import Track from "../models/Track";
import User from "../models/User"; // Tìm Artist
import Album from "../models/Album";
import Playlist from "../models/Playlist";

class SearchService {
  async searchAll(query: string) {
    const regex = new RegExp(query, "i");

    // Chạy song song 4 query để tối ưu tốc độ
    const [tracks, artists, albums, playlists] = await Promise.all([
      Track.find({ title: regex, status: "ready" })
        .limit(5)
        .populate("artist", "fullName"),

      User.find({ fullName: regex, role: "artist" })
        .limit(3)
        .select("fullName avatar"),

      Album.find({ title: regex }).limit(3).populate("artist", "fullName"),

      Playlist.find({ name: regex, isPublic: true })
        .limit(3)
        .populate("user", "fullName"),
    ]);

    return { tracks, artists, albums, playlists };
  }
}

export default new SearchService();
