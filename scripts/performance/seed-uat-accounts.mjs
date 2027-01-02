// Tiga akun sintetis untuk UAT lokal; hanya arka-development.
// Password acak ditulis ke .env.performance-uat.local (diabaikan Git), tidak dicetak.
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { withDevelopmentClient } from "./connect-development.mjs";

const ACCOUNTS = [
  ["penilai", "UAT Penilai (sintetis)"],
  ["reviewer", "UAT Reviewer (sintetis)"],
  ["mengetahui", "UAT Mengetahui (sintetis)"],
];

await withDevelopmentClient(async (db) => {
  const lines = [];
  await db.query("BEGIN");
  try {
    const { rows } = await db.query("SELECT count(*)::int AS total FROM performance_access WHERE is_active");
    if (rows[0].total) throw new Error("Akses penilaian sudah terisi. Tidak ada yang diubah.");
    for (const [peran, nama] of ACCOUNTS) {
      const id = `pm-uat-${peran}`;
      const email = `pm.uat.${peran}@example.invalid`;
      const password = randomBytes(15).toString("base64url");
      await db.query(
        `INSERT INTO users(id,nama_lengkap,email,email_verified,role,account_kind,is_active,activated_at)
         VALUES ($1,$2,$3,true,'staff','test',true,now())`,
        [id, nama, email],
      );
      await db.query(
        `INSERT INTO account(id,account_id,provider_id,user_id,password,created_at,updated_at)
         VALUES ($1,$2,'credential',$2,$3,now(),now())`,
        [randomUUID(), id, await hashPassword(password)],
      );
      await db.query("INSERT INTO performance_access(user_id,peran) VALUES ($1,$2)", [id, peran]);
      lines.push(`# ${peran}`, `${email}  ${password}`);
    }
    writeFileSync(".env.performance-uat.local", `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
    await db.query("COMMIT");
    console.log("3 akun uji dibuat; kredensial di .env.performance-uat.local");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
});
