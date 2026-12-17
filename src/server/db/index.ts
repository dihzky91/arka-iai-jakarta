import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "./schema";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.warn(
    "[db] DATABASE_URL belum di-set. Isi .env.local sebelum menjalankan query DB.",
  );
}

// WebSocket diperlukan di Node.js (development & SSR).
// Di edge runtime (Vercel Edge, Cloudflare Workers), WebSocket sudah tersedia secara native.
if (typeof globalThis.WebSocket === "undefined") {
  // Neon menggunakan WebSocket untuk koneksi. Saat koneksi idle/putus, `ws`
  // dapat mengirim event `error` setelah listener internal dilepas. Tanpa
  // listener tambahan, Node akan menganggapnya uncaught exception.
  class SafeWebSocket extends ws {
    constructor(address: string | URL, protocols?: string | string[]) {
      super(address, protocols);
      this.on("error", () => {
        // Never log transport errors: they can contain connection credentials.
        console.error("[db] WebSocket connection error");
      });
    }
  }

  neonConfig.webSocketConstructor = SafeWebSocket;
}

const pool = new Pool({
  connectionString: databaseUrl ?? "postgresql://invalid:invalid@invalid/invalid",
  max: 5,
  idleTimeoutMillis: 10_000,
});

pool.on("error", () => {
  // Keep the listener, but never serialize driver errors or connection options.
  console.error("[db] Neon pool connection error");
});

export const db = drizzle(pool, { schema });
export { schema };
export type DB = typeof db;
export type DBTransaction = Parameters<Parameters<DB["transaction"]>[0]>[0];
