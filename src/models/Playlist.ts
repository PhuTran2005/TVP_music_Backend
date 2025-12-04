import mongoose, { Schema, Document } from "mongoose";

export interface IPlaylist extends Document {
  name: string;
  slug: string;
  description?: string;
  coverImage: string;

  user: mongoose.Types.ObjectId; // Chủ sở hữu
  tracks: mongoose.Types.ObjectId[]; // Danh sách bài hát

  isPublic: boolean;
  totalTracks: number; // Tự động tính
}

const PlaylistSchema = new Schema<IPlaylist>(
  {
    name: { type: String, required: true, index: true },
    slug: { type: String, unique: true, index: true },

    user: { type: Schema.Types.ObjectId, ref: "User", required: true },

    description: { type: String },
    coverImage: {
      type: String,
      default:
        "https://res.cloudinary.com/demo/image/upload/v1/samples/music-cover.jpg",
    },

    tracks: [{ type: Schema.Types.ObjectId, ref: "Track" }],

    isPublic: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Virtual field: Đếm số bài hát
PlaylistSchema.virtual("totalTracks").get(function () {
  return this.tracks ? this.tracks.length : 0;
});

// Kích hoạt virtuals khi trả về JSON
PlaylistSchema.set("toJSON", { virtuals: true });
PlaylistSchema.set("toObject", { virtuals: true });

export default mongoose.model<IPlaylist>("Playlist", PlaylistSchema);
