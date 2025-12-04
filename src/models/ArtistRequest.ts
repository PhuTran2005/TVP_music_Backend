import mongoose, { Schema, Document } from "mongoose";

export interface IArtistRequest extends Document {
  user: mongoose.Types.ObjectId;
  stageName: string;
  bio?: string;
  avatar?: string;
  genres?: mongoose.Types.ObjectId[];
  socialLinks?: string[];
  demoLink?: string;
  status: "pending" | "approved" | "rejected";
  adminNote?: string;
}

const ArtistRequestSchema = new Schema<IArtistRequest>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stageName: { type: String, required: true },
    bio: { type: String },
    avatar: { type: String },
    genres: [{ type: Schema.Types.ObjectId, ref: "Genre" }],
    socialLinks: [{ type: String }],
    demoLink: { type: String },

    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    adminNote: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model<IArtistRequest>(
  "ArtistRequest",
  ArtistRequestSchema
);
