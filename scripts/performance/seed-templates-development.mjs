// Mengisi template penilaian dari workbook HRD ke arka-development. Nilai tidak pernah dibaca.
// Pemakaian: node scripts/performance/seed-templates-development.mjs <workbook.xlsx> <peta.json>
// peta.json: { "NAMA PADA WORKBOOK": "users.id" }. Kedua file bersifat rahasia dan tidak di-commit.
import { readFileSync } from "node:fs";
import XLSX from "xlsx";
import { withDevelopmentClient } from "./connect-development.mjs";

const [workbookPath, mapPath] = process.argv.slice(2);
if (!workbookPath || !mapPath) throw new Error("Butuh path workbook dan path peta JSON.");
const map = JSON.parse(readFileSync(mapPath, "utf8"));
const book = XLSX.read(readFileSync(workbookPath));

const blocks = [];
for (const sheetName of book.SheetNames) {
  const sheet = book.Sheets[sheetName];
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  let block = null;
  let bagian = null;
  for (let row = 1; row <= range.e.r + 1; row++) {
    const cell = (column) => sheet[`${column}${row}`];
    const a = String(cell("A")?.v ?? "").trim();
    const b = String(cell("B")?.v ?? "").trim();
    if (/^NAMA\s*:/i.test(a)) {
      block = { nama: a.replace(/^NAMA\s*:/i, "").trim(), items: [] };
      blocks.push(block);
      bagian = null;
    } else if (block && b === "Keterangan") {
      bagian = block.items.length ? "perilaku" : "tugas";
    } else if (block && bagian) {
      const weight = cell("D");
      if (weight?.f || /^jumlah$/i.test(a) || /^jumlah$/i.test(b)) bagian = null;
      else if (typeof weight?.v === "number" && b) {
        block.items.push({ bagian, uraian: b, bobotBp: Math.round(weight.v * 10_000) });
      } else if (b && block.items.length) {
        // Baris rincian tanpa bobot menjadi bagian dari kriteria di atasnya.
        block.items.at(-1).uraian += `\n${b}`;
      }
    }
  }
}

const unmapped = blocks.filter((block) => !map[block.nama]).length;
if (unmapped || blocks.length !== Object.keys(map).length) {
  throw new Error(`Peta tidak lengkap: ${blocks.length} blok, ${unmapped} tanpa pasangan.`);
}

await withDevelopmentClient(async (db) => {
  await db.query("BEGIN");
  try {
    const actor = (await db.query("SELECT user_id FROM performance_access WHERE peran='penilai' AND is_active")).rows[0]
      ?.user_id;
    if (!actor) throw new Error("Belum ada penilai.");
    for (const [index, block] of blocks.entries()) {
      const userId = map[block.nama];
      const existing = await db.query("SELECT 1 FROM performance_template WHERE subject_user_id=$1", [userId]);
      const total = (bagian) => block.items.filter((i) => i.bagian === bagian).reduce((sum, i) => sum + i.bobotBp, 0);
      const count = (bagian) => block.items.filter((i) => i.bagian === bagian).length;
      const summary = `blok ${index + 1}: tugas ${count("tugas")} (${total("tugas") / 100}%), perilaku ${count("perilaku")} (${total("perilaku") / 100}%)`;
      if (existing.rowCount) {
        console.log(summary, "-> sudah ada, dilewati");
        continue;
      }
      const { id } = (
        await db.query(
          "INSERT INTO performance_template(subject_user_id,versi,created_by) VALUES ($1,1,$2) RETURNING id",
          [userId, actor],
        )
      ).rows[0];
      const order = { tugas: 0, perilaku: 0 };
      for (const item of block.items) {
        await db.query(
          "INSERT INTO performance_template_item(template_id,bagian,urutan,uraian,bobot_bp) VALUES ($1,$2,$3,$4,$5)",
          [id, item.bagian, ++order[item.bagian], item.uraian, item.bobotBp],
        );
      }
      const ready = total("tugas") === 10_000 && total("perilaku") === 10_000;
      if (ready) {
        await db.query("UPDATE performance_template SET status='active', activated_at=now() WHERE id=$1", [id]);
      }
      await db.query("INSERT INTO performance_event(template_id,actor_id,aksi) VALUES ($1,$2,'template_seeded')", [id, actor]);
      console.log(summary, ready ? "-> aktif" : "-> draf");
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
});
