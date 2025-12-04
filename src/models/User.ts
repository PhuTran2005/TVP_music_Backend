import mongoose, { Schema, Document } from "mongoose";
import bcrypt from "bcryptjs";

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  fullName: string;
  username: string;
  email: string;
  password?: string;
  role: "user" | "artist" | "admin";
  avatar?: string;
  bio?: string;

  // Trạng thái
  isActive: boolean; // Admin dùng để khóa nick
  isVerified: boolean;

  // Auth
  verificationCode?: string;
  verificationCodeExpires?: Date;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
  refreshToken?: string;
  authProvider: "local" | "google";
  googleId?: string;

  // Relations
  artistProfile?: mongoose.Types.ObjectId;
  likedTracks: mongoose.Types.ObjectId[];

  // Social
  following: mongoose.Types.ObjectId[]; // Mình follow ai
  followers: mongoose.Types.ObjectId[]; // Ai follow mình

  createdAt: Date;
  updatedAt: Date;

  matchPassword(enteredPass: string): Promise<boolean>;
}

const UserSchema = new Schema<IUser>(
  {
    fullName: { type: String, required: true },
    username: { type: String, unique: true, sparse: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, select: false },
    role: { type: String, enum: ["user", "artist", "admin"], default: "user" },
    avatar: { type: String, default: "" },
    bio: { type: String, default: "" },

    isActive: { type: Boolean, default: true }, // Mặc định là active
    isVerified: { type: Boolean, default: false },

    verificationCode: { type: String, select: false },
    verificationCodeExpires: { type: Date, select: false },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    refreshToken: { type: String, select: false },
    authProvider: { type: String, enum: ["local", "google"], default: "local" },
    googleId: { type: String },

    artistProfile: { type: Schema.Types.ObjectId, ref: "Artist" },
    likedTracks: [{ type: Schema.Types.ObjectId, ref: "Track" }],
    following: [{ type: Schema.Types.ObjectId, ref: "User" }],
    followers: [{ type: Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);
// 3. MIDDLEWARES & METHODS

// Middleware: Hash password
// Bỏ tham số 'next' đi
UserSchema.pre("save", async function () {
  // Nếu password không đổi thì return luôn (tương đương xong việc)
  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password as string, salt);

  // Không cần gọi next(), hàm async tự động báo hiệu khi nó chạy xong
});

// Method: Check password
UserSchema.methods.matchPassword = async function (enteredPass: string) {
  return await bcrypt.compare(enteredPass, this.password as string);
};

// 4. EXPORT MODEL VỚI TYPE CHUẨN
export default mongoose.model<IUser>("User", UserSchema);
