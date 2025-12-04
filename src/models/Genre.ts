import mongoose, { Schema, Document } from "mongoose";

export interface IGenre extends Document {
  name: string;
  slug: string;
  description?: string;
  image?: string; // Ảnh đại diện cho thẻ Genre
}

const GenreSchema = new Schema<IGenre>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, unique: true, index: true },
    description: { type: String },
    image: { type: String, default: "" },
  },
  { timestamps: true }
);

export default mongoose.model<IGenre>("Genre", GenreSchema);
