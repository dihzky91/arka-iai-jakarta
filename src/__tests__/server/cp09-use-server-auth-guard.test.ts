import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * CP-09 G-01/G-09: berkas "use server" menjadikan SETIAP ekspor fungsi async sebagai endpoint
 * yang dapat dipanggil dari luar. Tes ini memindai seluruh src/server/actions dan gagal bila ada
 * ekspor tanpa pemanggilan otorisasi langsung, kecuali tercatat di allowlist beserta alasannya.
 * Heuristik statis: tidak menggantikan audit manual (regex AUTH hanya mengecek adanya pemanggilan,
 * bukan hasilnya), hanya mencegah regresi diam-diam.
 */
const ROOT = "src/server/actions";

const AUTH =
  /\b(require[A-Z]\w*|getSession|getCurrentUserAccess|getGlobalAccess|activeUser|getAttendanceAccess|getCourseLogbookAccess|resolveCourseLogbookAccess|requireSheetsUser|auth\.api\.\w+)\s*\(/;

/** "berkas::fungsi" -> alasan (publik by design, atau mendelegasikan ke fungsi yang diotorisasi). */
const ALLOWLIST: Record<string, string> = {
  // Publik/berbasis token by design.
  "ppl-evaluasi/responses.ts::getKuesionerByToken": "publik: akses via token kuesioner",
  "ppl-evaluasi/responses.ts::submitResponse": "publik: akses via token kuesioner",
  "sertifikat/verifikasi.ts::verifyByNoSertifikat": "publik: verifikasi sertifikat",
  "suratKeluar.ts::getSuratKeluarVerificationById": "publik: verifikasi QR surat keluar (kolom sensitif sudah dihapus di 7a2ec8c)",
  "tft/pendaftar.ts::submitPendaftaranTft": "publik: formulir pendaftaran, rate limit IP",
  "tft/periode.ts::getPeriodeTftBySlug": "publik: formulir pendaftaran",
  "tft/pertanyaan.ts::listPertanyaanPublic": "publik: formulir pendaftaran, hanya baca",
  // Mendelegasikan ke fungsi yang diotorisasi (diaudit manual). Fungsi absence/partial-absence memakai
  // activeUser() lokal (requireSession + cek aktif) sehingga terdeteksi langsung oleh heuristik.
  "jadwal-otomatis/assignments.ts::substituteInstructor": "delegasi ke bulkSubstituteInstructors (requirePermission)",
  "jadwal-otomatis/honorarium-batch-crud.ts::listHonorariumBatches": "delegasi ke listHonorariumBatchesPage (requireAnyCapability)",
  "jadwal-otomatis/honorarium-batch-workflow.ts::generateHonorariumBatch": "delegasi ke generateBatchCore (requirePermission)",
  "jadwal-otomatis/honorarium-batch-workflow.ts::generateHonorariumBatchFromSelection": "delegasi ke generateBatchCore (requirePermission)",
  "jadwal-otomatis/peserta/enrollment.ts::deletePeserta": "delegasi ke updateStatusEnrollment (requirePermission)",
  "googleSheets.ts::getGoogleSheetById": "delegasi ke listGoogleSheets (requireSheetsUser)",
  "project-core.ts::addProjectMembers": "delegasi ke bulkAddProjectMembers (requireProjectRole)",
  "project-integrations.ts::getProjectIntegrationsSummary": "tiga helper memanggil requireProjectViewer (baca; admin/anggota/pemegang projects:view)",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
  });
}

function unauthenticatedExports(): string[] {
  const out: string[] = [];
  for (const file of walk(ROOT)) {
    const src = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    if (!/^\s*["']use server["']/.test(src)) continue;
    const hits = [...src.matchAll(/^export\s+async\s+function\s+(\w+)/gm)];
    hits.forEach((h, i) => {
      const end = i + 1 < hits.length ? hits[i + 1]!.index! : src.length;
      if (!AUTH.test(src.slice(h.index!, end))) {
        out.push(`${file.slice(ROOT.length + 1).replace(/\\/g, "/")}::${h[1]}`);
      }
    });
  }
  return out;
}

describe("CP-09 G-01/G-09: ekspor 'use server' wajib terotorisasi", () => {
  const found = unauthenticatedExports();

  it("tidak ada ekspor tanpa otorisasi langsung di luar allowlist", () => {
    const unexpected = found.filter((k) => !(k in ALLOWLIST));
    expect(unexpected, `Ekspor tanpa otorisasi (tambahkan auth, pindahkan ke src/server/lib, atau audit lalu allowlist):\n${unexpected.join("\n")}`).toEqual([]);
  });

  it("berkas 'use server' tidak memakai bentuk ekspor yang lolos dari pemindai (export const = async, re-export)", () => {
    const bad: string[] = [];
    for (const file of walk(ROOT)) {
      const src = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
      if (!/^\s*["']use server["']/.test(src)) continue;
      if (/^export\s+(const|let)\s+\w+\s*(:[^=]+)?=\s*(async\b|\([^)]*\)\s*=>|\w+\s*=>)/m.test(src)) bad.push(`${file}: export const fungsi`);
      if (/^export\s*\{[^}]*\}\s*from\b/m.test(src) || /^export\s*\*\s*from\b/m.test(src)) bad.push(`${file}: re-export`);
    }
    expect(bad, "Gunakan 'export async function' agar terdeteksi guard, atau perluas pemindai").toEqual([]);
  });

  it("allowlist tidak menyimpan entri usang", () => {
    const stale = Object.keys(ALLOWLIST).filter((k) => !found.includes(k));
    expect(stale).toEqual([]);
  });

  it("helper internal yang dulu terbuka kini server-only dan bukan 'use server'", () => {
    for (const f of [
      "src/server/lib/ppl-project-sync.ts",
      "src/server/lib/honorarium-revalidate.ts",
      "src/server/lib/jadwal-generate.ts",
      "src/server/lib/peserta-recompute-status.ts",
    ]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain('import "server-only"');
      expect(src, f).not.toMatch(/^\s*["']use server["']/m);
    }
  });
});
