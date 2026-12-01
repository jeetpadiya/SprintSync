import express, { Express, Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import routes from "./routes/index.js";
import { requireEnv } from "./utils/env.js";

const app: Express = express();

const APP_URL = requireEnv("APP_URL").replace(/\/+$/, "");

// --- Global Middlewares ---
app.use(
  cors({
    origin: APP_URL,
    credentials: true, // Required for HttpOnly cookies
  })
);

app.use(cookieParser());
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// --- Mount All API Routes ---
app.use("/api", routes);

// 404 Not Found Handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
});

// Global Error Handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled error:", err);
  res.status(500).json({
    error: "Internal server error",
    code: "INTERNAL_ERROR",
  });
});

export default app;
