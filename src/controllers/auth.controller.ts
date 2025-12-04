import e, { Request, Response } from "express";
import catchAsync from "../utils/catchAsync";
import AuthService from "../services/auth.service";
import passport from "passport";
import { generateTokens, setRefreshTokenCookie } from "../utils/token";

// 1. Google Auth (Start) - Giữ nguyên vì là Redirect
export const googleAuth = passport.authenticate("google", {
  scope: ["profile", "email"],
  session: false,
});

// 2. Google Callback (End) - Giữ nguyên vì là Redirect
export const googleCallbackHandler = async (req: Request, res: Response) => {
  const user: any = req.user;

  if (!user) {
    return res.redirect(`${process.env.CLIENT_URL}/login?error=auth_failed`);
  }

  const { accessToken, refreshToken } = generateTokens(user._id, user.role);

  user.refreshToken = refreshToken;
  await user.save();
  setRefreshTokenCookie(res, refreshToken);

  res.redirect(`${process.env.CLIENT_URL}/auth/google?token=${accessToken}`);
};

// 3. Register
export const register = catchAsync(async (req: Request, res: Response) => {
  const user = await AuthService.register(req.body);

  // ✅ CHUẨN HÓA: Bọc email vào trong 'data'
  res.status(201).json({
    success: true,
    message: "Đăng ký thành công. Vui lòng kiểm tra email.",
    data: {
      email: user.email,
    },
  });
});

// 4. Verify Email
export const verifyEmail = catchAsync(async (req: Request, res: Response) => {
  const { email, otp } = req.body;
  const result = await AuthService.verifyEmail(email, otp);

  setRefreshTokenCookie(res, result.refreshToken);

  // ✅ CHUẨN HÓA: Bọc accessToken và user vào 'data'
  res.json({
    success: true,
    message: "Xác thực thành công!",
    data: {
      accessToken: result.accessToken,
      user: {
        id: result.user._id,
        username: result.user.username,
        fullName: result.user.fullName,
        role: result.user.role,
        email: result.user.email,

        avatar: result.user.avatar,
      },
    },
  });
});

// 5. Login
export const login = catchAsync(async (req: Request, res: Response) => {
  const result = await AuthService.login(req.body);

  // Case 1: Chưa verify (Lỗi nghiệp vụ)
  if (result.status === "UNVERIFIED") {
    return res.status(403).json({
      success: false,
      errorCode: "UNVERIFIED_ACCOUNT",
      message: "Tài khoản chưa được xác thực",
      data: {
        email: result.user.email,
      },
    });
  }

  // Case 2: Success
  const rememberMe = req.body.rememberMe;
  setRefreshTokenCookie(res, result.refreshToken!, rememberMe);

  // ✅ CHUẨN HÓA: Bọc vào 'data'
  res.json({
    success: true,
    message: "Đăng nhập thành công",
    data: {
      accessToken: result.accessToken,
      user: {
        id: result.user._id,
        email: result.user.email,
        username: result.user.username,
        fullName: result.user.fullName, // Nhất quán với Frontend
        role: result.user.role,
        avatar: result.user.avatar,
      },
    },
  });
});

// 6. Refresh Token
export const refreshAccessToken = catchAsync(
  async (req: Request, res: Response) => {
    const cookieToken = req.cookies.refreshToken;
    const result = await AuthService.refreshToken(cookieToken);

    setRefreshTokenCookie(res, result.refreshToken);

    // ✅ CHUẨN HÓA: Bọc vào 'data', đổi tên userInfo -> user cho đồng bộ với Login
    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: {
          id: result.user._id,
          username: result.user.username,
          email: result.user.email,
          fullName: result.user.fullName,
          role: result.user.role,
          avatar: result.user.avatar,
        },
      },
    });
  }
);

// 7. Get Me
export const getMe = (req: Request, res: Response) => {
  // ✅ CHUẨN HÓA: req.user đã là object, bọc vào data
  res.status(200).json({
    success: true,
    data: req.user,
  });
};

// 8. Logout
export const logout = catchAsync(async (req: Request, res: Response) => {
  res.clearCookie("refreshToken");

  // ✅ CHUẨN HÓA: Response đơn giản
  res.json({
    success: true,
    message: "Đăng xuất thành công",
  });
});

// 9. Resend OTP
export const resendOtp = catchAsync(async (req: Request, res: Response) => {
  await AuthService.resendOtp(req.body.email);

  // ✅ CHUẨN HÓA
  res.json({
    success: true,
    message: "Đã gửi lại mã xác thực vào email",
  });
});
// 10. Forgot Password
export const forgotPassword = catchAsync(
  async (req: Request, res: Response) => {
    await AuthService.forgotPassword(req.body.email);
    res.json({
      success: true,
      message: "Vui lòng kiểm tra email để đặt lại mật khẩu.",
    });
  }
);
// 11. Reset Password
export const resetPassword = catchAsync(async (req: Request, res: Response) => {
  // Token lấy từ URL params
  await AuthService.resetPassword(req.params.token, req.body.password);
  res.json({
    success: true,
    message: "Đổi mật khẩu thành công. Vui lòng đăng nhập lại.",
  });
});
