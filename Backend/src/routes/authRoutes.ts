import { Router } from "express";
import {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  updateProfile,
  googleAuthStart,
  googleAuthCallback,
  requestLoginOtp,
  verifyLoginOtp,
  requestPasswordReset,
  resetPassword,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createRateLimiter } from "../middleware/rateLimitMiddleware.js";

const router = Router();

const authCredentialsLimiter = createRateLimiter({
  keyPrefix: "auth-creds",
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: "Too many authentication attempts. Please try again in a few minutes.",
});

const otpRequestLimiter = createRateLimiter({
  keyPrefix: "otp-request",
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: "Too many OTP requests from this network. Please wait before trying again.",
});

const otpVerifyLimiter = createRateLimiter({
  keyPrefix: "otp-verify",
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many OTP verification attempts. Please try again later.",
});

// POST /api/auth/register
router.post("/register", authCredentialsLimiter, register);

// POST /api/auth/login
router.post("/login", authCredentialsLimiter, login);

// POST /api/auth/otp/request
router.post("/otp/request", otpRequestLimiter, requestLoginOtp);

// POST /api/auth/otp/verify
router.post("/otp/verify", otpVerifyLimiter, verifyLoginOtp);

// POST /api/auth/forgot-password
router.post("/forgot-password", otpRequestLimiter, requestPasswordReset);

// POST /api/auth/reset-password
router.post("/reset-password", otpVerifyLimiter, resetPassword);

// GET /api/auth/google
router.get("/google", googleAuthStart);

// GET /api/auth/google/callback
router.get("/google/callback", googleAuthCallback);

// POST /api/auth/refresh
router.post("/refresh", refresh);

// POST /api/auth/logout
router.post("/logout", logout);

// POST /api/auth/logout-all (Protected)
router.post("/logout-all", requireAuth, logoutAll);

// GET /api/auth/me (Protected)
router.get("/me", requireAuth, getMe);

// PATCH /api/auth/profile (Protected)
router.patch("/profile", requireAuth, updateProfile);

export default router;
