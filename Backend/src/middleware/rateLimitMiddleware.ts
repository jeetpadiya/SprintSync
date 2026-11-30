import { NextFunction, Request, Response } from "express";

interface RateLimiterOptions {
  keyPrefix: string;
  windowMs: number;
  maxRequests: number;
  message: string;
}

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();

// Periodically prune expired buckets to avoid unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets.entries()) {
    if (
      entry.timestamps.length === 0 ||
      now - entry.timestamps[entry.timestamps.length - 1]! > 60 * 60 * 1000
    ) {
      buckets.delete(key);
    }
  }
}, 10 * 60 * 1000).unref();

function resolveClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0]!.trim();
  }
  return req.ip || req.socket.remoteAddress || "unknown";
}

/**
 * Sliding-window IP rate limiter middleware to protect auth & OTP endpoints from API abuse.
 */
export function createRateLimiter({
  keyPrefix,
  windowMs,
  maxRequests,
  message,
}: RateLimiterOptions) {
  return (req: Request, res: Response, next: NextFunction): void | Response => {
    const now = Date.now();
    const clientIp = resolveClientIp(req);
    const bucketKey = `${keyPrefix}:${clientIp}`;

    const entry = buckets.get(bucketKey) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs);

    if (entry.timestamps.length >= maxRequests) {
      const oldestInWindow = entry.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + windowMs - now) / 1000)
      );

      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.setHeader("X-RateLimit-Limit", String(maxRequests));
      res.setHeader("X-RateLimit-Remaining", "0");

      return res.status(429).json({
        error: message,
        code: "RATE_LIMITED",
        retryAfterSeconds,
      });
    }

    entry.timestamps.push(now);
    buckets.set(bucketKey, entry);

    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, maxRequests - entry.timestamps.length))
    );

    next();
  };
}
