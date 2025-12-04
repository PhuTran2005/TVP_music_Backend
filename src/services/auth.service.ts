import User from "../models/User";
import ApiError from "../utils/ApiError";
import { generateTokens } from "../utils/token";
import { sendEmail } from "../utils/sendEmail";
import jwt from "jsonwebtoken";
import { generateUniqueSlug } from "../utils/slug";
import crypto from "crypto"; // Có sẵn trong Node.js
import bcrypt from "bcryptjs";
class AuthService {
  // 1. Đăng ký
  async register(data: any) {
    const { fullName, email, password } = data;

    // Check trùng email
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.authProvider === "google") {
        throw new ApiError(
          400,
          "Email này đã đăng ký bằng Google. Hãy đăng nhập bằng Google."
        );
      }
      throw new ApiError(400, "Email đã được sử dụng");
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpires = Date.now() + 15 * 60 * 1000;

    // Tạo username slug
    const username = await generateUniqueSlug(User, fullName, "username");

    const user = await User.create({
      fullName,
      username,
      email,
      password,
      isVerified: false,
      verificationCode: otp,
      verificationCodeExpires: otpExpires,
      authProvider: "local",
    });

    sendEmail(email, "Mã xác thực", `<h1>Mã OTP: ${otp}</h1>`).catch(
      console.error
    );

    return user;
  }

  // 2. Xác thực OTP
  // 2. Xác thực OTP
  async verifyEmail(email: string, otp: string) {
    // Tìm user chỉ bằng email và otp trước (Bỏ check hạn trong query)
    const user = await User.findOne({
      email,
      verificationCode: otp,
    }).select("+verificationCodeExpires"); // Phải select thêm trường này vì trong model nó ẩn

    if (!user) throw new ApiError(400, "Mã OTP không đúng");

    // Kiểm tra hạn bằng JS (Chính xác hơn query Mongo)
    if (
      user.verificationCodeExpires &&
      user.verificationCodeExpires < new Date()
    ) {
      throw new ApiError(400, "Mã OTP đã hết hạn");
    }

    // Nếu đã verified rồi thì return luôn (tránh lỗi logic)
    if (user.isVerified) {
      // Cấp lại token cho họ vào luôn
      const { accessToken, refreshToken } = generateTokens(
        user._id.toString(),
        user.role
      );
      return { user, accessToken, refreshToken };
    }

    user.isVerified = true;
    user.verificationCode = undefined;
    user.verificationCodeExpires = undefined;

    const { accessToken, refreshToken } = generateTokens(
      user._id.toString(),
      user.role
    );
    user.refreshToken = refreshToken;
    await user.save();

    return { user, accessToken, refreshToken };
  }

  // 3. Đăng nhập Form
  // 3. Đăng nhập Form
  async login(data: any) {
    const { email, password, rememberMe } = data; // Lấy rememberMe từ data

    const user: any = await User.findOne({ email }).select(
      "+password +isVerified"
    );

    if (!user || !(await user.matchPassword(password))) {
      throw new ApiError(401, "Email hoặc mật khẩu không đúng");
    }

    if (!user.isVerified) {
      return { status: "UNVERIFIED", user };
    }

    // Truyền rememberMe vào generateTokens (nếu hàm generateTokens của bạn hỗ trợ)
    const { accessToken, refreshToken } = generateTokens(
      user._id.toString(),
      user.role,
      rememberMe // <--- Truyền vào đây
    );

    user.refreshToken = refreshToken;
    await user.save();

    return { status: "SUCCESS", user, accessToken, refreshToken };
  }

  // 4. Refresh Token
  async refreshToken(cookieToken: string) {
    if (!cookieToken) throw new ApiError(401, "Không có token");

    try {
      const decoded: any = jwt.verify(
        cookieToken,
        process.env.JWT_REFRESH_SECRET!
      );
      const user: any = await User.findById(decoded.id).select("+refreshToken");

      if (!user || user.refreshToken !== cookieToken) {
        throw new ApiError(403, "Token không hợp lệ");
      }

      const { accessToken, refreshToken } = generateTokens(
        user._id.toString(),
        user.role
      );
      user.refreshToken = refreshToken;
      await user.save();

      return { accessToken, refreshToken, user };
    } catch (error) {
      throw new ApiError(403, "Phiên đăng nhập hết hạn");
    }
  }

  // 5. Gửi lại OTP
  async resendOtp(email: string) {
    const user = await User.findOne({ email });
    if (!user) throw new ApiError(404, "User không tồn tại");
    if (user.isVerified) throw new ApiError(400, "Đã xác thực rồi");

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.verificationCode = otp;
    user.verificationCodeExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    sendEmail(email, "Mã OTP mới", `<h1>Mã mới: ${otp}</h1>`).catch(
      console.error
    );
  }

  // 6. [MỚI] Xử lý đăng nhập Google (Logic tách từ Passport)
  async loginWithGoogle(profile: any) {
    const email = profile.emails?.[0]?.value;
    if (!email) throw new Error("No email found from Google");

    // A. Tìm User
    let user = await User.findOne({
      $or: [{ googleId: profile.id }, { email: email }],
    });

    if (user) {
      // Nếu user cũ chưa link Google -> Link vào
      if (!user.googleId) {
        user.googleId = profile.id;
        if (!user.avatar) user.avatar = profile.photos?.[0]?.value;
        if (!user.isVerified) user.isVerified = true;
        await user.save();
      }
      return user;
    }

    // B. Tạo mới
    const displayName = profile.displayName || email.split("@")[0];
    const username = await generateUniqueSlug(User, displayName, "username");

    user = await User.create({
      username,
      fullName: displayName,
      email,
      avatar: profile.photos?.[0]?.value || "",
      googleId: profile.id,
      authProvider: "google",
      isVerified: true,
      role: "user",
      password: `google-${Math.random().toString(36).slice(-8)}`,
    });

    return user;
  }
  // 1. Gửi yêu cầu quên mật khẩu
  async forgotPassword(email: string) {
    const user = await User.findOne({ email });
    if (!user) throw new ApiError(404, "Email không tồn tại trong hệ thống");

    if (user.authProvider === "google") {
      throw new ApiError(
        400,
        "Tài khoản này đăng nhập bằng Google, không thể reset mật khẩu."
      );
    }

    // Tạo token ngẫu nhiên (không cần JWT, chỉ cần chuỗi random)
    const resetToken = crypto.randomBytes(32).toString("hex");

    // Mã hóa token trước khi lưu vào DB (để nếu hacker hack DB cũng ko lấy đc token)
    const hashedToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpires = new Date(Date.now() + 10 * 60 * 1000); // Hết hạn sau 10 phút
    await user.save();

    // Gửi email (Link chứa token chưa mã hóa)
    const resetUrl = `${process.env.CLIENT_URL}/reset-password/${resetToken}`;

    const message = `
      <h1>Bạn đã yêu cầu đổi mật khẩu</h1>
      <p>Vui lòng bấm vào link bên dưới để đặt lại mật khẩu mới:</p>
      <a href="${resetUrl}" clicktracking=off>${resetUrl}</a>
      <p>Link này chỉ có hiệu lực trong 10 phút.</p>
    `;

    try {
      await sendEmail(user.email, "Đặt lại mật khẩu MusicHub", message);
      return { message: "Email đã được gửi" };
    } catch (error) {
      // Nếu gửi lỗi thì xóa token đi để user thử lại
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
      throw new ApiError(500, "Không thể gửi email, vui lòng thử lại sau");
    }
  }
  // 2. Đặt lại mật khẩu mới
  async resetPassword(token: string, newPassword: string) {
    // Mã hóa token từ URL để so sánh với token trong DB
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() }, // Token phải còn hạn
    });

    if (!user) throw new ApiError(400, "Link không hợp lệ hoặc đã hết hạn");

    // Đặt mật khẩu mới (Middleware pre-save sẽ tự hash)
    user.password = newPassword;

    // Xóa token đã dùng
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;

    await user.save();

    return { message: "Đổi mật khẩu thành công" };
  }
}

export default new AuthService();
