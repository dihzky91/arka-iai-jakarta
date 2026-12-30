// Menerapkan satu file SQL, dalam satu transaksi, hanya ke arka-development.
// Pemakaian: node scripts/performance/apply-development.mjs <file.sql>
import { readFileSync } from "node:fs";
import { withDevelopmentClient } from "./connect-development.mjs";

const file = process.argv[2];
if (!file) throw new Error("Sebutkan file SQL yang akan diterapkan.");
const ddl = readFileSync(file, "utf8");

await withDevelopmentClient(async (client) => {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query(ddl);
    await client.query("COMMIT");
    console.log(file, "diterapkan.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
});
