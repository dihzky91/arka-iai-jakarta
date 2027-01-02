// Menandai jenis setiap akun SESUDAH migrasi 0100-0104 dan SEBELUM kode baru naik ke production.
// Tidak menebak: setiap akun dipilih sendiri. Tidak ada yang disimpan sebelum konfirmasi terakhir.
//
// 1. Buat .env.rilis.local (tidak ikut Git) berisi: RELEASE_DATABASE_URL="postgresql://..."
// 2. Lihat keadaan saja : node --env-file=.env.rilis.local scripts/release/classify-accounts.mjs --cek
// 3. Tandai akun        : node --env-file=.env.rilis.local scripts/release/classify-accounts.mjs
import { createInterface } from "node:readline/promises";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

const JENIS = [
  ["employee", "Pegawai"],
  ["system", "Akun sistem"],
  ["test", "Akun pengujian"],
  ["non_employee", "Nonpegawai"],
];
const LABEL = Object.fromEntries([...JENIS, ["unclassified", "Belum diklasifikasi"]]);
const MIGRASI = [
  ["0100", "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'account_kind') AS ada"],
  ["0101", "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'jenis_pegawai' AND column_default IS NULL) AS ada"],
  ["0102", "SELECT to_regclass('public.performance_event') IS NOT NULL AS ada"],
  ["0103", "SELECT count(*) = 2 AS ada FROM pg_trigger WHERE tgname IN ('performance_account_guard', 'performance_invitation_guard')"],
  ["0104", "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'performance_access_peran_check' AND pg_get_constraintdef(oid) LIKE '%pemantau%') AS ada"],
];

class Batal extends Error {}

function connect() {
  // Sengaja bukan DATABASE_URL, supaya tidak tertukar dengan database development.
  if (!process.env.RELEASE_DATABASE_URL) throw new Batal("RELEASE_DATABASE_URL belum diisi. Baca petunjuk di awal file ini.");
  const url = new URL(process.env.RELEASE_DATABASE_URL);
  neonConfig.webSocketConstructor = ws;
  return { pool: new Pool({ connectionString: url.toString() }), nama: url.hostname.split(".")[0].replace(/-pooler$/, "") };
}

async function periksa(client) {
  const belum = [];
  for (const [nomor, sql] of MIGRASI) {
    const { ada } = (await client.query(sql)).rows[0];
    console.log(`  Migrasi ${nomor}: ${ada ? "terpasang" : "BELUM"}`);
    if (!ada) belum.push(nomor);
  }
  if (belum.length) throw new Batal(`Pasang dulu migrasi ${belum.join(", ")}. Tidak ada yang diubah.`);
  const { rows } = await client.query("SELECT account_kind::text AS jenis, count(*)::int AS jumlah FROM users GROUP BY 1 ORDER BY 1");
  for (const row of rows) console.log(`  ${LABEL[row.jenis]}: ${row.jumlah}`);
}

async function tandai(client, prompt, nama) {
  const { rows: akun } = await client.query(`SELECT id, nama_lengkap, email, role::text AS role, is_super_admin, is_active, jabatan
    FROM users WHERE account_kind = 'unclassified' ORDER BY is_active DESC, nama_lengkap, id`);
  if (!akun.length) return console.log("\nSemua akun sudah diklasifikasi. Kode baru boleh naik.");

  console.log(`\n${akun.length} akun perlu ditandai. Ketik ${JENIS.map(([, label], i) => `${i + 1} = ${label}`).join(", ")}, b = kembali, q = batal.`);
  console.log("Yang absen atau mengajukan cuti harus Pegawai. Akun nonaktif milik mantan pegawai juga Pegawai.\n");
  const pilihan = [];
  while (pilihan.length < akun.length) {
    const a = akun[pilihan.length];
    const ket = [a.email, a.is_super_admin ? "super admin" : a.role, a.jabatan, a.is_active ? null : "NONAKTIF"].filter(Boolean).join(" | ");
    const jawab = (await prompt.question(`[${pilihan.length + 1}/${akun.length}] ${a.nama_lengkap} (${ket}): `)).trim().toLowerCase();
    if (jawab === "q") throw new Batal("Dibatalkan. Tidak ada yang diubah.");
    if (jawab === "b") pilihan.pop();
    else if (/^[1-4]$/.test(jawab)) pilihan.push(JENIS[Number(jawab) - 1][0]);
    else console.log("  Ketik 1, 2, 3, 4, b, atau q.");
  }

  console.log("\nRingkasan:");
  for (const [jenis, label] of JENIS) {
    const daftar = akun.filter((_, i) => pilihan[i] === jenis).map((a) => a.nama_lengkap);
    if (daftar.length) console.log(`  ${label} (${daftar.length}): ${daftar.join(", ")}`);
  }
  const jawab = (await prompt.question(`\nKetik "${nama}" untuk menyimpan, atau Enter untuk batal: `)).trim();
  if (jawab !== nama) throw new Batal("Dibatalkan. Tidak ada yang diubah.");

  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    for (const [i, a] of akun.entries()) {
      const { rowCount } = await client.query(
        "UPDATE users SET account_kind = $2::account_kind, updated_at = now() WHERE id = $1 AND account_kind = 'unclassified'", [a.id, pilihan[i]]);
      if (rowCount !== 1) throw new Batal("Ada akun yang berubah di tengah jalan. Tidak ada yang disimpan, jalankan lagi.");
      await client.query("INSERT INTO audit_log (aksi, entitas_type, entitas_id, detail) VALUES ('ACCOUNT_KIND_UPDATED', 'users', $1, $2::jsonb)",
        [a.id, JSON.stringify({ previous: "unclassified", next: pilihan[i], via: "release-script" })]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  console.log(`\nTersimpan: ${akun.length} akun.`);
  const { sisa } = (await client.query("SELECT count(*)::int AS sisa FROM users WHERE account_kind = 'unclassified'")).rows[0];
  console.log(sisa ? `Masih ada ${sisa} akun baru yang belum ditandai. Jalankan lagi.` : "Semua akun sudah diklasifikasi. Kode baru boleh naik.");
}

let pool;
const prompt = createInterface({ input: process.stdin, output: process.stdout });
try {
  const koneksi = connect();
  pool = koneksi.pool;
  const client = await pool.connect();
  try {
    console.log(`Database: ${koneksi.nama}`);
    await periksa(client);
    if (!process.argv.includes("--cek")) await tandai(client, prompt, koneksi.nama);
  } finally {
    client.release();
  }
} catch (error) {
  // Tanpa detail error mentah: bisa memuat alamat database.
  console.error(error instanceof Batal ? error.message : `Gagal: ${error?.code ?? error?.name ?? "tidak diketahui"}. Tidak ada yang disimpan.`);
  process.exitCode = 1;
} finally {
  prompt.close();
  await pool?.end();
}
