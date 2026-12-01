import { NextFunction, Request, Response } from "express";
import { hasEnv, requireEnv } from "../utils/env.js";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface TurnstileVerifyResponse {
  success: boolean;
  "error-codes"?: string[];
  hostname?: string;
  action?: string;
}

function resolveClientIp(req: Request): string {
  const cfConnectingIp = req.headers["cf-connecting-ip"];
  if (typeof cfConnectingIp === "string" && cfConnectingIp.trim()) {
    return cfConnectingIp.trim();
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0]!.trim();
  }
  return req.ip || req.socket.remoteAddress || "";
}

/**
 * Strictly verifies Cloudflare Turnstile response token (`req.body.turnstileToken`)
 * against TURNSTILE_SECRET_KEY with no dev bypass or secret fallbacks.
 */
export async function verifyTurnstile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void | Response> {
  if (!hasEnv("TURNSTILE_SECRET_KEY")) {
    return res.status(503).json({
      error: "TURNSTILE_SECRET_KEY is not configured on the server.",
      code: "TURNSTILE_NOT_CONFIGURED",
    });
  }

  const secretKey = requireEnv("TURNSTILE_SECRET_KEY");

  const token =
    typeof req.body?.turnstileToken === "string"
      ? req.body.turnstileToken.trim()
      : "";

  if (!token || token.length > 4096) {
    return res.status(400).json({
      error: "Please complete the Cloudflare Turnstile verification.",
      code: "TURNSTILE_REQUIRED",
    });
  }

  try {
    const params = new URLSearchParams({
      secret: secretKey,
      response: token,
    });
    const clientIp = resolveClientIp(req);
    if (clientIp) {
      params.set("remoteip", clientIp);
    }

    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
      signal: AbortSignal.timeout(8000),
    });

    const data = (await response
      .json()
      .catch(() => null)) as TurnstileVerifyResponse | null;

    if (!response.ok || !data?.success) {
      console.warn(
        "Cloudflare Turnstile verification failed:",
        data?.["error-codes"] ?? response.status
      );
      return res.status(403).json({
        error: "Verification challenge expired or failed. Please try again.",
        code: "TURNSTILE_FAILED",
      });
    }

    return next();
  } catch (error) {
    console.error("Cloudflare Turnstile verify error:", error);
    return res.status(503).json({
      error: "Unable to reach verification service. Please try again.",
      code: "TURNSTILE_UNAVAILABLE",
    });
  }
}
