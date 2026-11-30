import { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { and, desc, eq, gt, ilike, or, sql } from "drizzle-orm";
import { db } from "../db/db.js";
import {
  users,
  refreshTokens,
  emailOtps,
  workspaces,
  workspaceMembers,
  workspaceInvitations,
} from "../db/schema.js";
import {
  ACCESS_COOKIE_OPTIONS,
  REFRESH_COOKIE_OPTIONS,
  SESSION_HINT_COOKIE_OPTIONS,
  clearAuthCookies,
} from "../utils/cookieOptions.js";
import {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  otpRequestSchema,
  otpVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../utils/authSchemas.js";
import { AuthRequest } from "../middleware/authMiddleware.js";
import {
  sendLoginOtpEmail,
  sendPasswordResetEmail,
} from "../services/emailService.js";

/**
 * Helper to get the JWT secrets (with fallback to JWT_SECRET)
 */
const getSecrets = () => {
  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;

  if (!accessSecret || !refreshSecret) {
    throw new Error("FATAL: JWT secrets are not configured in environment variables.");
  }

  return { accessSecret, refreshSecret };
};

interface IssueTokensParams {
  res: Response;
  user: { id: string; email: string; role: string };
  familyId?: string;
  userAgent: string | null;
}

/**
 * Issues an access + refresh JWT pair, persists the SHA-256 refresh token hash,
 * and attaches HttpOnly cookies to the response.
 */
const issueSessionTokens = async ({
  res,
  user,
  familyId = crypto.randomUUID(),
  userAgent,
}: IssueTokensParams): Promise<void> => {
  const { accessSecret, refreshSecret } = getSecrets();

  const accessToken = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      jti: crypto.randomUUID(),
    },
    accessSecret,
    {
      algorithm: "HS256",
      expiresIn: "15m",
    }
  );

  const refreshToken = jwt.sign(
    {
      sub: user.id,
      familyId,
      jti: crypto.randomUUID(),
    },
    refreshSecret,
    {
      algorithm: "HS256",
      expiresIn: "7d",
    }
  );

  const tokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash,
    familyId,
    userAgent,
    expiresAt,
  });

  res.cookie("access_token", accessToken, ACCESS_COOKIE_OPTIONS);
  res.cookie("refresh_token", refreshToken, REFRESH_COOKIE_OPTIONS);
  res.cookie("has_session", "1", SESSION_HINT_COOKIE_OPTIONS);
};

/**
 * Auto-accepts any pending workspace invitations addressed to the given email.
 */
const acceptPendingInvitations = async (
  userId: string,
  email: string
): Promise<void> => {
  const pendingInvites = await db
    .select({
      id: workspaceInvitations.id,
      workspaceId: workspaceInvitations.workspaceId,
      role: workspaceInvitations.role,
    })
    .from(workspaceInvitations)
    .where(eq(workspaceInvitations.email, email));

  if (pendingInvites.length === 0) return;

  const seenWorkspaceIds = new Set<string>();
  const memberRows = pendingInvites
    .filter((inv) => {
      if (seenWorkspaceIds.has(inv.workspaceId)) return false;
      seenWorkspaceIds.add(inv.workspaceId);
      return true;
    })
    .map((inv) => ({
      workspaceId: inv.workspaceId,
      userId,
      role: inv.role || "MEMBER",
    }));

  if (memberRows.length > 0) {
    await db.insert(workspaceMembers).values(memberRows);
  }
  await db
    .delete(workspaceInvitations)
    .where(eq(workspaceInvitations.email, email));
};

export const register = async (req: Request, res: Response): Promise<void | Response> => {
  try {
    // 1. Validate & Normalize Input
    const parseResult = registerSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { name, email, password } = parseResult.data;

    // 2. Conflict Check (Enumeration-safe: no internal IDs or stack traces leaked)
    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existingUser.length > 0) {
      return res.status(409).json({
        error: "An account with this email already exists",
        code: "EMAIL_ALREADY_EXISTS",
      });
    }

    // 3. Strong Password Hashing (Cost factor 12)
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    // 4. Create User Record
    const [newUser] = await db
      .insert(users)
      .values({
        name,
        email,
        passwordHash,
        role: "MEMBER",
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        createdAt: users.createdAt,
      });

    if (!newUser) {
      return res.status(500).json({
        error: "Failed to create user account",
        code: "USER_CREATION_FAILED",
      });
    }

    // 4b. Auto-accept any pending workspace invitations for this email
    await acceptPendingInvitations(newUser.id, email);

    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, newUser.id));

    // 5. Issue Dual Tokens (Session Initialization) & Set HttpOnly Cookies
    await issueSessionTokens({
      res,
      user: { id: newUser.id, email: newUser.email, role: newUser.role },
      userAgent: req.headers["user-agent"] || null,
    });

    // 6. Respond with Sanitized User Profile (Tokens strictly omitted from JSON)
    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        title: null,
        workspaces: userWorkspaces,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);
    return res.status(500).json({
      error: "Internal server error during registration",
      code: "INTERNAL_ERROR",
    });
  }
};



// Cost-12 dummy hash for constant-time comparison when email is not found
const DUMMY_HASH = "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LewfYp01l.qM6Gv1y";

/**
 * POST /api/auth/login
 * 
 * Invariants Enforced:
 * 1. Normalized inputs & strict Zod validation
 * 2. Constant-time timing-attack prevention (executes dummy hash compare if user doesn't exist)
 * 3. Safe enumeration prevention (generic 401 INVALID_CREDENTIALS)
 * 4. Dual-token issuance (15m Access Token, 7d Refresh Token with Family Tracking)
 * 5. Refresh token hashed with SHA-256 before persisting to DB
 * 6. Tokens delivered exclusively via HttpOnly Set-Cookie headers (never in JSON body)
 * 7. Passwords/hashes strictly omitted from all responses
 */
export const login = async (req: Request, res: Response): Promise<void | Response> => {
  try {
    // 1. Validate & Normalize Input
    const parseResult = loginSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { email, password } = parseResult.data;

    // 2. Lookup User
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // 3. Constant-time password verification (prevents timing attacks)
    const hashToCompare = user?.passwordHash || DUMMY_HASH;
    const isPasswordValid = await bcrypt.compare(password, hashToCompare);

    if (user && !user.passwordHash) {
      return res.status(401).json({
        error:
          "This account uses Google Sign-In. Please continue with Google or log in with Email OTP.",
        code: "GOOGLE_ACCOUNT_ONLY",
      });
    }

    if (!user || !isPasswordValid) {
      return res.status(401).json({
        error: "Invalid credentials",
        code: "INVALID_CREDENTIALS",
      });
    }

    // 4. Issue Dual Tokens (Session Initialization) & Set HttpOnly Cookies
    await issueSessionTokens({
      res,
      user: { id: user.id, email: user.email, role: user.role },
      userAgent: req.headers["user-agent"] || null,
    });

    // 5. Fetch user's workspaces
    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, user.id));

    // 8. Respond with Sanitized User Profile (Tokens strictly omitted from JSON)
    return res.status(200).json({
      success: true,
      message: "Logged in successfully",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        title: user.title,
        avatarUrl: user.avatarUrl,
        workspaces: userWorkspaces,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({
      error: "Internal server error during login",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/auth/refresh
 * Rotates the refresh token with reuse detection and issues a fresh access_token + refresh_token pair.
 */
export const refresh = async (req: Request, res: Response): Promise<void | Response> => {
  try {
    const incomingToken = req.cookies?.refresh_token as string | undefined;

    if (!incomingToken) {
      clearAuthCookies(res);
      return res.status(401).json({
        error: "Refresh token required",
        code: "NO_REFRESH_TOKEN",
      });
    }

    const { refreshSecret } = getSecrets();
    let decoded: jwt.JwtPayload;

    try {
      decoded = jwt.verify(incomingToken, refreshSecret, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch (err) {
      clearAuthCookies(res);
      if (err instanceof jwt.TokenExpiredError) {
        return res.status(401).json({
          error: "Refresh token expired",
          code: "REFRESH_TOKEN_EXPIRED",
        });
      }
      return res.status(401).json({
        error: "Invalid refresh token",
        code: "INVALID_REFRESH_TOKEN",
      });
    }

    const userId = decoded.sub as string | undefined;
    const familyId = decoded.familyId as string | undefined;

    if (!userId || !familyId) {
      clearAuthCookies(res);
      return res.status(401).json({
        error: "Invalid refresh token payload",
        code: "INVALID_REFRESH_TOKEN",
      });
    }

    const tokenHash = crypto.createHash("sha256").update(incomingToken).digest("hex");

    const [existingToken] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    // Reuse detection: missing record or already revoked token -> revoke entire token family
    if (!existingToken || existingToken.revoked) {
      await db
        .update(refreshTokens)
        .set({ revoked: true })
        .where(eq(refreshTokens.familyId, existingToken?.familyId || familyId));

      clearAuthCookies(res);
      return res.status(401).json({
        error: "Refresh token reuse detected",
        code: "TOKEN_REUSE_DETECTED",
      });
    }

    if (existingToken.expiresAt <= new Date()) {
      await db
        .update(refreshTokens)
        .set({ revoked: true })
        .where(eq(refreshTokens.id, existingToken.id));

      clearAuthCookies(res);
      return res.status(401).json({
        error: "Refresh token expired",
        code: "REFRESH_TOKEN_EXPIRED",
      });
    }

    // Atomically claim the current refresh token so concurrent requests cannot double-rotate
    const [claimedToken] = await db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(and(eq(refreshTokens.id, existingToken.id), eq(refreshTokens.revoked, false)))
      .returning({ id: refreshTokens.id });

    if (!claimedToken) {
      await db
        .update(refreshTokens)
        .set({ revoked: true })
        .where(eq(refreshTokens.familyId, existingToken.familyId));

      clearAuthCookies(res);
      return res.status(401).json({
        error: "Refresh token reuse detected",
        code: "TOKEN_REUSE_DETECTED",
      });
    }

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, existingToken.userId))
      .limit(1);

    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({
        error: "User account not found",
        code: "USER_NOT_FOUND",
      });
    }

    await issueSessionTokens({
      res,
      user,
      familyId: existingToken.familyId,
      userAgent: req.headers["user-agent"] || null,
    });

    return res.status(200).json({
      success: true,
      authenticated: true,
    });
  } catch (error) {
    console.error("Refresh token error:", error);
    return res.status(500).json({
      error: "Internal server error during token refresh",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/auth/logout
 * Revokes the current refresh token and clears all auth cookies.
 */
export const logout = async (req: Request, res: Response): Promise<void | Response> => {
  try {
    const incomingToken = req.cookies?.refresh_token as string | undefined;

    if (incomingToken) {
      const tokenHash = crypto.createHash("sha256").update(incomingToken).digest("hex");
      await db
        .update(refreshTokens)
        .set({ revoked: true })
        .where(eq(refreshTokens.tokenHash, tokenHash));
    }

    clearAuthCookies(res);
    return res.status(200).json({
      success: true,
      message: "Logged out",
    });
  } catch (error) {
    console.error("Logout error:", error);
    clearAuthCookies(res);
    return res.status(200).json({
      success: true,
      message: "Logged out",
    });
  }
};

/**
 * POST /api/auth/logout-all
 * Revokes every refresh token belonging to the authenticated user.
 */
export const logoutAll = async (req: AuthRequest, res: Response): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    await db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(eq(refreshTokens.userId, req.user.id));

    clearAuthCookies(res);
    return res.status(200).json({
      success: true,
      message: "Logged out from all sessions",
    });
  } catch (error) {
    console.error("Logout all error:", error);
    return res.status(500).json({
      error: "Internal server error during logout",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * GET /api/auth/me
 * Protected endpoint to return the current authenticated user profile
 */
export const getMe = async (req: AuthRequest, res: Response): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        title: users.title,
        avatarUrl: users.avatarUrl,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, req.user.id))
      .limit(1);

    if (!user) {
      return res.status(404).json({
        error: "User not found",
        code: "USER_NOT_FOUND",
      });
    }

    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, user.id));

    return res.status(200).json({
      success: true,
      user: {
        ...user,
        workspaces: userWorkspaces,
      },
    });
  } catch (error) {
    console.error("Get me error:", error);
    return res.status(500).json({
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * PATCH /api/auth/profile
 * Updates user display name and title
 */
export const updateProfile = async (req: AuthRequest, res: Response): Promise<void | Response> => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
    }

    const parseResult = updateProfileSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { name, title } = parseResult.data;

    const [updatedUser] = await db
      .update(users)
      .set({
        ...(name ? { name } : {}),
        ...(title !== undefined ? { title } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.user.id))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        title: users.title,
        avatarUrl: users.avatarUrl,
      });

    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, req.user.id));

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: {
        ...updatedUser,
        workspaces: userWorkspaces,
      },
    });
  } catch (error) {
    console.error("Update profile error:", error);
    return res.status(500).json({
      error: "Internal server error",
      code: "INTERNAL_ERROR",
    });
  }
};

function getGoogleOAuthConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const redirectUri = (
    process.env.GOOGLE_REDIRECT_URI ||
    "http://localhost:3000/api/auth/google/callback"
  ).trim();

  if (!clientId || !clientSecret) return null;

  let frontendOrigin = (process.env.FRONTEND_URL || "").trim();
  if (!frontendOrigin) {
    try {
      frontendOrigin = new URL(redirectUri).origin;
    } catch {
      frontendOrigin = "http://localhost:3000";
    }
  }

  return { clientId, clientSecret, redirectUri, frontendOrigin };
}

function getSafeAuthReturnPath(raw: unknown): "/login" | "/register" {
  return raw === "/register" ? "/register" : "/login";
}

const GOOGLE_STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/auth/google",
  maxAge: 10 * 60 * 1000, // 10 minutes
};

/**
 * GET /api/auth/google
 * Starts Google OAuth 2.0 login/signup flow with signed CSRF state + HttpOnly nonce cookie.
 */
export const googleAuthStart = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  const config = getGoogleOAuthConfig();
  const returnTo = getSafeAuthReturnPath(req.query.returnTo);

  if (!config) {
    return res.redirect(
      `http://localhost:3000${returnTo}?oauthError=${encodeURIComponent(
        "Google OAuth is not configured on the server."
      )}`
    );
  }

  try {
    const { accessSecret } = getSecrets();
    const nonce = crypto.randomUUID();
    const state = jwt.sign({ nonce, returnTo }, accessSecret, {
      algorithm: "HS256",
      expiresIn: "10m",
    });

    res.cookie("google_oauth_state", nonce, GOOGLE_STATE_COOKIE_OPTIONS);

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });

    return res.redirect(
      `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
    );
  } catch (error) {
    console.error("Google OAuth start error:", error);
    return res.redirect(
      `${config.frontendOrigin}${returnTo}?oauthError=${encodeURIComponent(
        "Failed to start Google sign-in."
      )}`
    );
  }
};

/**
 * GET /api/auth/google/callback
 * Exchanges Google authorization code, verifies ID token, creates/links user, and sets session cookies.
 */
export const googleAuthCallback = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  const config = getGoogleOAuthConfig();
  const fallbackOrigin = config?.frontendOrigin || "http://localhost:3000";
  let returnTo: "/login" | "/register" = "/login";

  const { maxAge: _m, ...clearStateOpts } = GOOGLE_STATE_COOKIE_OPTIONS;
  const cookieNonce = req.cookies?.google_oauth_state as string | undefined;
  res.clearCookie("google_oauth_state", clearStateOpts);

  const failRedirect = (msg: string) =>
    res.redirect(
      `${fallbackOrigin}${returnTo}?oauthError=${encodeURIComponent(msg)}`
    );

  if (!config) {
    return failRedirect("Google OAuth is not configured on the server.");
  }

  const oauthError = typeof req.query.error === "string" ? req.query.error : null;
  if (oauthError) {
    return failRedirect("Google sign-in was cancelled or denied.");
  }

  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";

  if (!code || !state || !cookieNonce) {
    return failRedirect("Invalid or expired Google OAuth session. Please try again.");
  }

  try {
    const { accessSecret } = getSecrets();
    const decoded = jwt.verify(state, accessSecret, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;

    if (decoded.returnTo === "/register") {
      returnTo = "/register";
    }

    if (!decoded.nonce || decoded.nonce !== cookieNonce) {
      return failRedirect("Google OAuth state verification failed.");
    }

    // 1. Exchange authorization code for tokens
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenJson = (await tokenRes.json()) as {
      id_token?: string;
      access_token?: string;
      error_description?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenJson.id_token) {
      console.error("Google token exchange error:", tokenJson);
      return failRedirect("Could not verify authorization with Google.");
    }

    // 2. Verify Google ID token claims
    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(
        tokenJson.id_token
      )}`
    );
    const info = (await infoRes.json()) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
    };

    const isValidIssuer =
      info.iss === "https://accounts.google.com" ||
      info.iss === "accounts.google.com";
    const isVerifiedEmail =
      info.email_verified === true || info.email_verified === "true";

    if (
      !infoRes.ok ||
      info.aud !== config.clientId ||
      !isValidIssuer ||
      !isVerifiedEmail ||
      !info.sub ||
      !info.email
    ) {
      return failRedirect("Google account email could not be verified.");
    }

    const googleId = String(info.sub);
    const email = String(info.email).trim().toLowerCase();
    const displayName =
      typeof info.name === "string" && info.name.trim()
        ? info.name.trim().slice(0, 255)
        : email.split("@")[0] || "SprintSync User";
    const avatarUrl =
      typeof info.picture === "string" && info.picture.trim()
        ? info.picture.trim()
        : null;

    // 3. Find existing user by googleId or email, or create a new user
    const [existing] = await db
      .select()
      .from(users)
      .where(or(eq(users.googleId, googleId), ilike(users.email, email)))
      .limit(1);

    let activeUser: {
      id: string;
      email: string;
      role: string;
      title: string | null;
    };

    if (existing) {
      if (existing.googleId && existing.googleId !== googleId) {
        return failRedirect(
          "This email is already linked to a different Google account."
        );
      }

      const updates: {
        googleId?: string;
        avatarUrl?: string | null;
        updatedAt?: Date;
      } = {};
      if (!existing.googleId) updates.googleId = googleId;
      if (!existing.avatarUrl && avatarUrl) updates.avatarUrl = avatarUrl;

      if (Object.keys(updates).length > 0) {
        updates.updatedAt = new Date();
        await db.update(users).set(updates).where(eq(users.id, existing.id));
      }

      activeUser = {
        id: existing.id,
        email: existing.email,
        role: existing.role,
        title: existing.title,
      };
    } else {
      const [created] = await db
        .insert(users)
        .values({
          name: displayName,
          email,
          passwordHash: null,
          googleId,
          authProvider: "GOOGLE",
          avatarUrl,
          role: "MEMBER",
        })
        .returning({
          id: users.id,
          email: users.email,
          role: users.role,
          title: users.title,
        });

      if (!created) {
        return failRedirect("Failed to create account from Google sign-in.");
      }

      await acceptPendingInvitations(created.id, email);
      activeUser = created;
    }

    // 4. Issue HttpOnly access/refresh cookies & session hint
    await issueSessionTokens({
      res,
      user: {
        id: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
      },
      userAgent: req.headers["user-agent"] || null,
    });

    // 5. Route cleanly matching frontend getPostAuthPath
    const userWorkspaces = await db
      .select({ id: workspaces.id })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, activeUser.id));

    let nextPath = "/";
    if (userWorkspaces.length === 0) {
      nextPath = "/create-workspace";
    } else if (activeUser.title === null || activeUser.title === undefined) {
      nextPath = "/onboarding";
    }

    return res.redirect(`${config.frontendOrigin}${nextPath}`);
  } catch (error) {
    console.error("Google OAuth callback error:", error);
    return failRedirect("Google sign-in failed. Please try again.");
  }
};

type OtpPurpose = "LOGIN_OTP" | "PASSWORD_RESET";

const OTP_COOLDOWN_SECONDS = 120; // 2-minute resend timer
const OTP_LOGIN_EXPIRY_MINUTES = 10;
const PASSWORD_RESET_EXPIRY_MINUTES = 15;
const OTP_MAX_ATTEMPTS = 5;
const OTP_HOURLY_EMAIL_LIMIT = 5;

function hashOtpCode(purpose: OtpPurpose, email: string, code: string): string {
  return crypto
    .createHash("sha256")
    .update(`${purpose}:${email.toLowerCase()}:${code}`)
    .digest("hex");
}

/**
 * Shared helper that enforces 2-minute cooldown, hourly limit, and sends a hashed 6-digit OTP.
 */
async function issueEmailOtp(params: {
  res: Response;
  email: string;
  purpose: OtpPurpose;
  expiryMinutes: number;
  genericSuccessMessage: string;
  sendEmail: (to: string, code: string, expiresMinutes: number) => Promise<{ sent: boolean; error?: string }>;
}): Promise<Response> {
  const { res, email, purpose, expiryMinutes, genericSuccessMessage, sendEmail } =
    params;
  const now = Date.now();

  // 1. Enforce strict 2-minute resend cooldown per (email, purpose)
  const [latestOtp] = await db
    .select({ createdAt: emailOtps.createdAt })
    .from(emailOtps)
    .where(and(eq(emailOtps.email, email), eq(emailOtps.purpose, purpose)))
    .orderBy(desc(emailOtps.createdAt))
    .limit(1);

  if (latestOtp) {
    const elapsedSeconds = Math.floor(
      (now - latestOtp.createdAt.getTime()) / 1000
    );
    if (elapsedSeconds < OTP_COOLDOWN_SECONDS) {
      const retryAfterSeconds = OTP_COOLDOWN_SECONDS - elapsedSeconds;
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds}s before requesting a new code.`,
        code: "OTP_COOLDOWN",
        retryAfterSeconds,
      });
    }
  }

  // 2. Enforce hourly per-email send cap to prevent inbox flooding
  const oneHourAgo = new Date(now - 60 * 60 * 1000);
  const [hourlyCountRow] = await db
    .select({ count: sql<number>`count(${emailOtps.id})::int` })
    .from(emailOtps)
    .where(
      and(
        eq(emailOtps.email, email),
        eq(emailOtps.purpose, purpose),
        gt(emailOtps.createdAt, oneHourAgo)
      )
    );

  if (Number(hourlyCountRow?.count ?? 0) >= OTP_HOURLY_EMAIL_LIMIT) {
    return res.status(429).json({
      error:
        "Too many verification codes requested for this email. Please try again later.",
      code: "OTP_HOURLY_LIMIT",
      retryAfterSeconds: 900,
    });
  }

  // 3. Look up user (Google-registered or Email-registered)
  const [existingUser] = await db
    .select({
      id: users.id,
      email: users.email,
    })
    .from(users)
    .where(ilike(users.email, email))
    .limit(1);

  if (!existingUser) {
    // Enumeration-safe response without revealing account existence
    return res.status(200).json({
      success: true,
      message: genericSuccessMessage,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
      expiresInMinutes: expiryMinutes,
    });
  }

  // 4. Invalidate prior unconsumed OTPs for this purpose and issue a new 6-digit code
  await db
    .update(emailOtps)
    .set({ consumed: true })
    .where(
      and(
        eq(emailOtps.email, email),
        eq(emailOtps.purpose, purpose),
        eq(emailOtps.consumed, false)
      )
    );

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashOtpCode(purpose, email, code);
  const expiresAt = new Date(now + expiryMinutes * 60 * 1000);

  const [createdOtp] = await db
    .insert(emailOtps)
    .values({
      email,
      purpose,
      codeHash,
      expiresAt,
    })
    .returning({ id: emailOtps.id });

  const emailResult = await sendEmail(existingUser.email, code, expiryMinutes);

  if (!emailResult.sent) {
    if (createdOtp) {
      await db.delete(emailOtps).where(eq(emailOtps.id, createdOtp.id));
    }
    return res.status(502).json({
      error:
        emailResult.error ||
        "Could not deliver email. Please check email provider configuration.",
      code: "EMAIL_DELIVERY_FAILED",
    });
  }

  return res.status(200).json({
    success: true,
    message: genericSuccessMessage,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
    expiresInMinutes: expiryMinutes,
  });
}

/**
 * Shared helper that validates and consumes an OTP code (max 5 attempts, timing-safe).
 */
async function verifyEmailOtpCode(params: {
  res: Response;
  email: string;
  purpose: OtpPurpose;
  code: string;
}): Promise<typeof users.$inferSelect | null> {
  const { res, email, purpose, code } = params;

  const [user] = await db
    .select()
    .from(users)
    .where(ilike(users.email, email))
    .limit(1);

  if (!user) {
    res.status(401).json({
      error: "Invalid or expired verification code",
      code: "INVALID_OTP",
    });
    return null;
  }

  const [otpRow] = await db
    .select()
    .from(emailOtps)
    .where(
      and(
        eq(emailOtps.email, email),
        eq(emailOtps.purpose, purpose),
        eq(emailOtps.consumed, false)
      )
    )
    .orderBy(desc(emailOtps.createdAt))
    .limit(1);

  if (!otpRow || otpRow.expiresAt.getTime() < Date.now()) {
    if (otpRow) {
      await db
        .update(emailOtps)
        .set({ consumed: true })
        .where(eq(emailOtps.id, otpRow.id));
    }
    res.status(401).json({
      error: "Verification code expired or invalid. Please request a new code.",
      code: "INVALID_OTP",
    });
    return null;
  }

  const incomingHash = hashOtpCode(purpose, email, code);
  const isMatch =
    incomingHash.length === otpRow.codeHash.length &&
    crypto.timingSafeEqual(
      Buffer.from(incomingHash),
      Buffer.from(otpRow.codeHash)
    );

  if (!isMatch) {
    const nextAttempts = otpRow.attempts + 1;
    const exhausted = nextAttempts >= OTP_MAX_ATTEMPTS;

    await db
      .update(emailOtps)
      .set({
        attempts: nextAttempts,
        consumed: exhausted,
      })
      .where(eq(emailOtps.id, otpRow.id));

    if (exhausted) {
      res.status(429).json({
        error:
          "Too many incorrect verification attempts. Please request a new code.",
        code: "OTP_MAX_ATTEMPTS",
      });
      return null;
    }

    res.status(401).json({
      error: `Invalid verification code. ${
        OTP_MAX_ATTEMPTS - nextAttempts
      } attempt(s) remaining.`,
      code: "INVALID_OTP",
    });
    return null;
  }

  await db
    .update(emailOtps)
    .set({ consumed: true })
    .where(eq(emailOtps.id, otpRow.id));

  return user;
}

/**
 * POST /api/auth/otp/request
 * Generates a 6-digit email OTP with strict 2-minute resend cooldown and hourly per-email limits.
 */
export const requestLoginOtp = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  try {
    const parseResult = otpRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    return await issueEmailOtp({
      res,
      email: parseResult.data.email,
      purpose: "LOGIN_OTP",
      expiryMinutes: OTP_LOGIN_EXPIRY_MINUTES,
      genericSuccessMessage:
        "If an account exists for this email, a 6-digit login code has been sent.",
      sendEmail: (to, code, expiresMinutes) =>
        sendLoginOtpEmail({ to, code, expiresMinutes }),
    });
  } catch (error) {
    console.error("Request login OTP error:", error);
    return res.status(500).json({
      error: "Internal server error while sending login code",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/auth/otp/verify
 * Verifies a 6-digit email OTP (max 5 attempts) and issues full HttpOnly JWT session cookies.
 */
export const verifyLoginOtp = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  try {
    const parseResult = otpVerifySchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { email, code } = parseResult.data;
    const user = await verifyEmailOtpCode({
      res,
      email,
      purpose: "LOGIN_OTP",
      code,
    });
    if (!user) return;

    await acceptPendingInvitations(user.id, user.email);

    await issueSessionTokens({
      res,
      user: { id: user.id, email: user.email, role: user.role },
      userAgent: req.headers["user-agent"] || null,
    });

    const userWorkspaces = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        role: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, user.id));

    return res.status(200).json({
      success: true,
      message: "Logged in successfully",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        title: user.title,
        avatarUrl: user.avatarUrl,
        workspaces: userWorkspaces,
      },
    });
  } catch (error) {
    console.error("Verify login OTP error:", error);
    return res.status(500).json({
      error: "Internal server error while verifying login code",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/auth/forgot-password
 * Sends a 6-digit password reset code with a 2-minute resend cooldown and hourly cap.
 */
export const requestPasswordReset = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  try {
    const parseResult = forgotPasswordSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    return await issueEmailOtp({
      res,
      email: parseResult.data.email,
      purpose: "PASSWORD_RESET",
      expiryMinutes: PASSWORD_RESET_EXPIRY_MINUTES,
      genericSuccessMessage:
        "If an account exists for this email, a password reset code has been sent.",
      sendEmail: (to, code, expiresMinutes) =>
        sendPasswordResetEmail({ to, code, expiresMinutes }),
    });
  } catch (error) {
    console.error("Request password reset error:", error);
    return res.status(500).json({
      error: "Internal server error while sending reset code",
      code: "INTERNAL_ERROR",
    });
  }
};

/**
 * POST /api/auth/reset-password
 * Verifies the reset code, updates passwordHash (also enabling password login for Google users),
 * revokes all active refresh tokens, and clears cookies.
 */
export const resetPassword = async (
  req: Request,
  res: Response
): Promise<void | Response> => {
  try {
    const parseResult = resetPasswordSchema.safeParse(req.body);
    if (!parseResult.success) {
      return res.status(400).json({
        error: "Validation failed",
        code: "VALIDATION_ERROR",
        details: parseResult.error.flatten().fieldErrors,
      });
    }

    const { email, code, newPassword } = parseResult.data;
    const user = await verifyEmailOtpCode({
      res,
      email,
      purpose: "PASSWORD_RESET",
      code,
    });
    if (!user) return;

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await db
      .update(users)
      .set({
        passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    // Revoke all active refresh token families across devices on password reset
    await db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(eq(refreshTokens.userId, user.id));

    clearAuthCookies(res);

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({
      error: "Internal server error while resetting password",
      code: "INTERNAL_ERROR",
    });
  }
};