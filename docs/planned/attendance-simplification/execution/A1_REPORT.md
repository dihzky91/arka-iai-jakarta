# A1 — Integrasi main

- Tanggal 11 Desember 2026. Owner Codex, reviewer Claude. Business logic simplifikasi tetap di gate berikutnya.
- Branch kerja `refactor/attendance-simplification`.
- Base dan HEAD sebelum integrasi `35544ea3d3b4eb2e1b752ec2a444a4ba01944008`, disimpan di checkpoint lokal `checkpoint/attendance-simplification-a1`.
- `origin/main` hasil fetch `91ab62130f20a53ecc6edb4922f3a55eed03e89b`, diverifikasi sebagai MERGE_HEAD. HEAD hasil A1 adalah commit merge yang memuat laporan ini. `git log -1 --format='%H %P %s'` menampilkan SHA hasil dan kedua parent.

## Konflik dan dampak

| Area | Resolusi dan dampak |
| --- | --- |
| `cuti.ts`, satu konflik tekstual | Pertahankan emit approver tahap 1 di executor transaksi bersama request, approval steps dan audit. Gunakan `rule.effectiveLabelTahap1` dari main untuk notifikasi dan step tersimpan agar fallback satu tahap konsisten. Pertahankan event key `created-approver`, delegasi dan CC transaksional. Rule dan opsi form main mempertahankan locked step-2, fallback self-requester, dan pemilihan manual saat approver default tidak eligible. |
| `saldoCuti.ts` auto-merge | Config main memvalidasi approver aktif/eligible, hanya menyimpan default pada dua tahap dan mencatat audit. Pertahankan integrasi riwayat libur dan dirty reminder dari checkpoint pada alur terkait. |
| Schema dan SQL auto-merge | Perubahan schema menyertakan kolom nullable default approver dengan FK SET NULL, sesuai SQL 0083 Cuti dari main. File 0084–0089 dan journal identik dengan base. Tidak ada nomor bertabrakan atau perubahan ledger di repo. Ledger live belum diperiksa dan merupakan gate B. |
| Honorarium | Permission alternatif main dipertahankan untuk list, export, report dan instructors. Producer workflow dan library notification dari checkpoint tidak berubah. |
| Tukar Jadwal | Perbaikan layout mobile masuk dari main. Action domain dan producer notifikasi tetap dari checkpoint. |
| Penugasan dan Attendance | Action Penugasan, clock, reminder dan engine/worker push tidak berubah terhadap base. Suite Fase 1–4 tetap lulus. |

## File dalam hasil integrasi terhadap parent pertama

- `drizzle/migrations/0083_cuti_locked_step2_approver.sql`
- `src/__tests__/server/cuti-approver-rule.test.ts`
- `src/components/cuti/CutiForm.tsx`
- `src/components/cuti/KonfigurasiCutiForm.tsx`
- `src/components/jadwal-ujian/TukarJadwalView.tsx`
- `src/lib/validators/saldoCuti.schema.ts`
- `src/server/actions/cuti.ts`
- `src/server/actions/jadwal-otomatis/honorarium-batch-crud.ts`
- `src/server/actions/jadwal-otomatis/honorarium-export.ts`
- `src/server/actions/jadwal-otomatis/honorarium-report.ts`
- `src/server/actions/jadwal-otomatis/instructors.ts`
- `src/server/actions/saldoCuti.ts`
- `src/server/db/schema.ts`
- `src/server/lib/cuti-approvers.ts`
- `src/server/lib/saldo-cuti.ts`
- `docs/planned/attendance-simplification/PROGRESS.md` dan laporan ini.

## Validasi lokal

Node v22.24.0 sesuai engines. Child process menggunakan environment minimal, nilai file dotenv lokal dibayangi, target DB dummy loopback dan kanal eksternal tanpa kredensial. Build mode production berjalan lokal dengan konfigurasi sintetis. Tidak ada eksekusi DDL, deployment atau pengiriman nyata.

| Perintah pada Node terisolasi | Hasil |
| --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Exit 0. |
| `node node_modules/eslint/bin/eslint.js . --no-cache` | Exit 0, 0 error dan 12 warning di file yang tidak berubah. |
| `node node_modules/vitest/vitest.mjs run` | Exit 0, 552 tes / 66 file. Baseline sebelumnya 547 / 65. Main menambah lima tes rule approver. |
| `node node_modules/vitest/vitest.mjs run cuti honorarium jadwal-ujian notification-engine push-delivery phase1 phase2 phase3 phase4 project-shared` | Exit 0, 215 tes / 35 file. |
| `node node_modules/next/dist/bin/next build` | Exit 0. Next.js 16.2.6, 14 halaman statis. Satu warning NFT tracing pada jalur storage/sertifikat yang tidak berubah. |
| `git diff --check`, `git diff --cached --check` | Exit 0. |

Tidak ada suite gagal. Vitest mencatat stderr mock schema Narasumber PPL (export projects), dan fixture jalur gagal cron/push. Source terkait Narasumber identik dengan base. Cakupan Tukar Jadwal mobile dan submit Penugasan mencakup review diff, typecheck dan build. Smoke end-to-end kedua alur dan Postgres nyata tetap terbuka.

## Preview dan handoff

`vercel.json` identik dengan kedua parent. Git auto-deploy hanya diaktifkan untuk main, wildcard memblokir branch kerja. Tidak ada workflow GitHub yang didefinisikan di repo atau tindakan manual deploy yang dilakukan. Mapping env Preview di dashboard tidak diperiksa. Jika Preview nantinya diotorisasi, operator perlu membuktikan DATABASE_URL mengarah ke Development/staging yang terisolasi dan delivery outbound tetap nonaktif. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)

Claude meninjau commit terhadap kedua parent. Fokus pada fallback approver, label di step dan notifikasi, invariants transaksi/rollback dan consumer RBAC Honorarium. Cocokkan file SQL 0083 dengan schema, pastikan payload dan event key existing terjaga, dan catat gap Postgres, UI mobile dan Preview dashboard. Risiko AF-01 dan gate release tetap terbuka, serta AF-06/AF-07 berada di A2. A1 siap independent review. Pembukaan A2 menunggu sign-off Claude dan persetujuan Product Owner.

[Tracker](../PROGRESS.md) · [Kontrak unit](../IMPLEMENTATION_TASKS.md)
