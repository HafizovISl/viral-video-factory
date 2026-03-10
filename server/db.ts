import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

// Prevent unhandled pool errors from crashing the server
pool.on("error", (err) => {
  console.error("[DB] Pool error (connection dropped):", err.message);
});

export const db = drizzle(pool, { schema });

// Retries a DB operation on transient connection errors (e.g. "terminating connection")
export async function withDbRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      const isTransient =
        err.message?.includes("terminating connection") ||
        err.message?.includes("Connection terminated") ||
        err.message?.includes("connection refused") ||
        err.message?.includes("ECONNRESET") ||
        err.code === "57P01" || // admin shutdown
        err.code === "08006" || // connection failure
        err.code === "08003";   // connection does not exist
      if (isTransient && attempt < retries) {
        const delay = attempt * 500;
        console.warn(`[DB] Transient error on attempt ${attempt}, retrying in ${delay}ms: ${err.message}`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw new Error("withDbRetry: unreachable");
}
