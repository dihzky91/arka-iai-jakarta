// Membuat password baru untuk tiga akun uji penilaian; hanya arka-development.
// Simpan di scripts/performance/, lalu: node scripts/performance/reset-uat-passwords.mjs
// Password ditulis ke .env.performance-uat.local (diabaikan Git), tidak dicetak.
import { randomBytes } from "node:crypto";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { withDevelopmentClient } from "./connect-development.mjs";

const FILE = ".env.performance-uat.local";
const PERAN = ["penilai", "reviewer", "mengetahui"];

if (existsSync(FILE)) throw new Error(`${FILE} sudah ada. Tidak ada yang diubah.`);

await withDevelopmentClient(async (db) => {
    const lines = [];
    let written = false;
    await db.query("BEGIN");
    try {
        for (const peran of PERAN) {
            const id = `pm-uat-${peran}`;
            const email = `pm.uat.${peran}@example.invalid`;
            const password = randomBytes(15).toString("base64url");
            const { rowCount } = await db.query(
                `UPDATE account a SET password = $1, updated_at = now() FROM users u
         WHERE a.user_id = u.id AND a.provider_id = 'credential'
           AND u.id = $2 AND u.email = $3 AND u.account_kind = 'test'`,
                [await hashPassword(password), id, email],
            );
            if (rowCount !== 1) throw new Error(`Akun uji ${peran} tidak ditemukan. Tidak ada yang diubah.`);
            await db.query("DELETE FROM session WHERE user_id = $1", [id]);
            lines.push(`# ${peran}`, `${email}  ${password}`);
        }
        writeFileSync(FILE, `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
        written = true;
        await db.query("COMMIT");
        console.log(`Password 3 akun uji diganti; lihat ${FILE}`);
    } catch (error) {
        await db.query("ROLLBACK");
        if (written) unlinkSync(FILE);
        throw error;
    }
});