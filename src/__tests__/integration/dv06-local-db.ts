// Destructive fixture setup is opt-in and restricted to a disposable local database.
import type { Pool } from "pg";

export function validateDv06LocalUrl(raw: string | undefined, consent: string | undefined): string | undefined {
  if (!raw) return undefined;
  const url = new URL(raw);
  if (
    consent !== "1" ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    !/^\/arka_dv06_test(?:_[a-z0-9]+)*$/.test(url.pathname) ||
    url.search || url.hash
  ) {
    throw new Error("DV06 requires explicit consent (DV06_ALLOW_DESTRUCTIVE_TESTS=1), 127.0.0.1, explicit port, and a disposable arka_dv06_test database; no URL query or fragment.");
  }
  return raw;
}

export async function assertDv06Database(pool: Pool, url: string) {
  const expected = new URL(url).pathname.slice(1);
  const { rows } = await pool.query<{ db: string; address: string }>(
    "select current_database() as db, host(inet_server_addr()) as address",
  );
  if (rows[0]?.db !== expected || rows[0]?.address !== "127.0.0.1") {
    throw new Error("DV06 refused unexpected database identity.");
  }
}
