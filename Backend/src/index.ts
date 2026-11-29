import http from "node:http";
import dotenv from "dotenv";
import app from "./app.js";
import { db } from "./db/db.js";
import { sql } from "drizzle-orm";
import { initSocketServer } from "./socket.js";

dotenv.config();

const PORT = process.env.PORT || 5000;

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
