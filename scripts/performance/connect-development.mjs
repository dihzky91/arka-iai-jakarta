// Koneksi khusus skrip PM: hanya endpoint Neon arka-pengembangan / arka-development.
import nextEnv from "@next/env";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

const DEVELOPMENT_ENDPOINT = "ep-tiny-cell-biyvto5n";

export async function withDevelopmentClient(run) {
  nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
  const url = new URL(process.env.DATABASE_URL);
  const endpoint = url.hostname.split(".")[0].replace(/-pooler$/, "");
  if (endpoint !== DEVELOPMENT_ENDPOINT || url.pathname !== "/neondb") {
    throw new Error("DATABASE_URL bukan database arka-development. Dibatalkan.");
  }
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: url.toString() });
  const client = await pool.connect();
  try {
    return await run(client);
  } finally {
    client.release();
    await pool.end();
  }
}
