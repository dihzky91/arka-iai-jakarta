// Mengganti password tiga akun uji penilaian dengan satu password pilihan sendiri; hanya arka-development.
// Simpan di scripts/performance/, lalu: node scripts/performance/reset-uat-passwords.mjs
import { createInterface } from "node:readline/promises";
import { hashPassword } from "better-auth/crypto";
import { withDevelopmentClient } from "./connect-development.mjs";

const PERAN = ["penilai", "reviewer", "mengetahui"];

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const password = (await prompt.question("Password baru untuk 3 akun UAT (minimal 10 karakter): ")).trim();
prompt.close();
if (password.length < 10) {
    console.error("Terlalu pendek. Tidak ada yang diubah.");
    process.exit(1);
}

await withDevelopmentClient(async (db) => {
    await db.query("BEGIN");
    try {
        for (const peran of PERAN) {
            const id = `pm-uat-${peran}`;
            const { rowCount } = await db.query(
                `UPDATE account a SET password = $1, updated_at = now() FROM users u
         WHERE a.user_id = u.id AND a.provider_id = 'credential'
           AND u.id = $2 AND u.email = $3 AND u.account_kind = 'test'`,
                [await hashPassword(password), id, `pm.uat.${peran}@example.invalid`],
            );
            if (rowCount !== 1) throw new Error(`Akun uji ${peran} tidak ditemukan. Tidak ada yang diubah.`);
            await db.query("DELETE FROM session WHERE user_id = $1", [id]);
        }
        await db.query("COMMIT");
    } catch (error) {
        await db.query("ROLLBACK");
        throw error;
    }
});
console.log("Berhasil. Password yang sama berlaku untuk:");
for (const peran of PERAN) console.log(`  pm.uat.${peran}@example.invalid`);