import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import { db } from "./db/db.js";
import { sql } from "drizzle-orm";
import { initSocketServer } from "./socket.js";
import { requireEnv, validateBackendEnv } from "./utils/env.js";

validateBackendEnv();

const PORT = Number(requireEnv("PORT"));
if (!Number.isInteger(PORT) || PORT <= 0) {
  throw new Error(`FATAL: Invalid PORT value "${process.env.PORT}".`);
}

const httpServer = http.createServer(app);
initSocketServer(httpServer);

httpServer.listen(PORT, async () => {
  console.log(`🚀 SprintSync Backend running on http://localhost:${PORT}`);

  // Test connection to Neon PostgreSQL
  try {
    await db.execute(sql`SELECT 1;`);
    console.log("✅ Neon PostgreSQL connected successfully!");
  } catch (error) {
    console.error("❌ Database connection error:", error);
  }
});
