import mongoose, { Schema, Document } from "mongoose";

export interface IArtist extends Document {
  user: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  bio?: string;
  avatar: string;
  coverImage?: string;
  genres: mongoose.Types.ObjectId[];

  // ✅ THÊM DÒNG NÀY
  socialLinks: string[];

  totalFollowers: number;
  totalPlays: number;

  isVerified: boolean;
}

const ArtistSchema = new Schema<IArtist>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    name: { type: String, required: true, index: true },
    slug: { type: String, unique: true, index: true },
    bio: { type: String, default: "" },
    avatar: { type: String, required: true },
    coverImage: { type: String, default: "" },
    genres: [{ type: Schema.Types.ObjectId, ref: "Genre" }],

    // ✅ THÊM DÒNG NÀY TRONG SCHEMA
    socialLinks: [{ type: String }],

    totalFollowers: { type: Number, default: 0 },
    totalPlays: { type: Number, default: 0 },

    isVerified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

ArtistSchema.index({ name: "text" });

export default mongoose.model<IArtist>("Artist", ArtistSchema);
