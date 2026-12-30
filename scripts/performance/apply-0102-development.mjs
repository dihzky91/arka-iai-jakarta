// Menerapkan 0102 sekali, dalam satu transaksi, hanya ke arka-development.
import { readFileSync } from "node:fs";
import { withDevelopmentClient } from "./connect-development.mjs";

const ddl = readFileSync("drizzle/migrations/0102_performance_management.sql", "utf8");

await withDevelopmentClient(async (client) => {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query(ddl);
    await client.query("COMMIT");
    console.log("0102 diterapkan.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
});
