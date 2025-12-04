import mongoose, { Schema, Document } from "mongoose";

export interface IAlbum extends Document {
  title: string;
  slug: string;
  artist: mongoose.Types.ObjectId;
  description?: string;
  coverImage: string;

  type: "album" | "single" | "ep";
  genres?: mongoose.Types.ObjectId[];
  releaseDate: Date;

  totalTracks: number; // Tự động tính
  totalDuration: number; // Tự động tính (giây)

  isPublic: boolean;
}

const AlbumSchema = new Schema<IAlbum>(
  {
    title: { type: String, required: true, index: true },
    slug: { type: String, unique: true, index: true },

    artist: { type: Schema.Types.ObjectId, ref: "User", required: true },

    description: { type: String },
    coverImage: {
      type: String,
      default:
        "https://res.cloudinary.com/demo/image/upload/v1/samples/music-cover.jpg",
    },

    type: { type: String, enum: ["album", "single", "ep"], default: "album" },
    genres: [{ type: Schema.Types.ObjectId, ref: "Genre" }],
    releaseDate: { type: Date, default: Date.now },

    totalTracks: { type: Number, default: 0 },
    totalDuration: { type: Number, default: 0 },

    isPublic: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true }, // Để hiện field ảo khi response
    toObject: { virtuals: true },
  }
);

// VIRTUAL: Liên kết ngược sang bảng Track
// Tìm những Track có field 'album' trùng với _id của Album này
AlbumSchema.virtual("tracks", {
  ref: "Track",
  localField: "_id",
  foreignField: "album",
  justOne: false,
  options: { sort: { trackNumber: 1, createdAt: 1 } }, // Sắp xếp bài hát
});

export default mongoose.model<IAlbum>("Album", AlbumSchema);
