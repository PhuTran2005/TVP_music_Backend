import mongoose, { Schema, Document } from "mongoose";

export interface ITrack extends Document {
  title: string;
  slug: string;
  artist: mongoose.Types.ObjectId; // Chủ sở hữu (User ID)
  album?: mongoose.Types.ObjectId;

  originalUrl: string;
  hlsUrl?: string;
  coverImage?: string;

  duration: number;
  genres: mongoose.Types.ObjectId[];
  description?: string;

  status: "pending" | "processing" | "ready" | "failed" | "rejected";
  isPublic: boolean;

  playCount: number;
  likeCount: number;
}

const TrackSchema = new Schema<ITrack>(
  {
    title: { type: String, required: true, index: true },
    slug: { type: String, unique: true, index: true },

    artist: { type: Schema.Types.ObjectId, ref: "User", required: true },
    album: { type: Schema.Types.ObjectId, ref: "Album" },

    originalUrl: { type: String, required: true },
    hlsUrl: { type: String },
    coverImage: { type: String },

    duration: { type: Number, default: 0 },
    genres: [{ type: Schema.Types.ObjectId, ref: "Genre" }],
    description: { type: String },

    status: {
      type: String,
      enum: ["pending", "processing", "ready", "failed", "rejected"],
      default: "pending",
    },
    isPublic: { type: Boolean, default: true },

    playCount: { type: Number, default: 0 },
    likeCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

TrackSchema.index({ title: "text", genre: "text" });

export default mongoose.model<ITrack>("Track", TrackSchema);
