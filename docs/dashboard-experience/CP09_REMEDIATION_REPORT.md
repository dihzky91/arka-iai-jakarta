# CP-09 — Laporan Remediasi Final & Kesiapan Rilis

Basis QA: `c1eb221` (CP-08E, CONDITIONAL GO). Commit kode CP-09: **`4615b55`** pada `refactor/dashboard-experience`.
Tidak ada perubahan database (tanpa migrasi), tanpa deployment production, tanpa merge ke `main`, tanpa dependensi baru.

## 1. Rekomendasi

**CONDITIONAL GO — production tetap HOLD.** Perbaikan terbukti pada kode, SQL PostgreSQL lokal sekali pakai (bukan Neon), unit test, typecheck, lint dan build. **Verifikasi ulang di staging terhadap `4615b55` BELUM dilakukan**: Vercel tidak membuat preview otomatis untuk commit ini selama ±4 menit setelah push (daftar deployment belum memuatnya), dan saya tidak memicu deployment manual (di luar scope). Kondisi sebelum GO: (1) preview `4615b55` tersedia, (2) uji ulang F14/F15/F16/F17/F09/I1/I3 di staging dengan 5 akun sintetis, (3) keputusan PO atas D-1, (4) review independen Codex lalu ChatGPT.

## 2. Keputusan yang membutuhkan PO

**D-1.** "Administrator dengan otoritas RBAC" ditafsirkan sebagai mekanisme yang sudah ada (`isAdmin` = role admin atau Super Admin), tanpa pelebaran. Admin melihat semua project; semua pengguna lain hanya project yang ia owner/anggota. Agenda dashboard tetap hanya-anggota bahkan bagi admin (agenda pribadi). Jika admin harus dibatasi per-project, perlu kebijakan dan kemungkinan migrasi baru (butuh persetujuan PO).

## 3. Temuan, akar masalah, resolusi

| ID | Akar masalah | Resolusi | Bukti |
|---|---|---|---|
| QA-F14 (P2) | `getCalendarMonthFeed` mengambil project dan milestone tanpa filter keanggotaan; baris legacy `calendar_events.entitas_type='project'` bersifat publik | Helper bersama `projectVisibilityCondition` (SQL `exists` pada `project_members`; admin tanpa filter), diterapkan ke query project, milestone, dan lokasi; baris legacy project dikecualikan; tanpa `projects:view` dua query dilewati | PG: 9 tes isolasi; kontrol negatif: 8 dari 9 GAGAL pada kode lama |
| Tambahan A | Aksi server kalender (`createCalendarEvent`, `sync*`, `remove*`) tanpa autentikasi | `requireSession()` ditambahkan pada 13 aksi | tes + kode |
| Tambahan B | IDOR: `getCalendarEvents`, `updateCalendarEvent`, `deleteCalendarEvent`, `getUpcomingDeadlines` menerima `userId` dari klien | userId dibandingkan dengan sesi; beda → `Forbidden`; `getCalendarEvents` untuk userId lain hanya agenda publiknya | PG |
| Tambahan C | `getProjectsReport`, `listGlobalTimesheets`, `getGlobalTimesheetSummary` mengembalikan SEMUA project ke pemegang `projects:view` | Filter visibilitas yang sama; laporan menjadi 1 statement | PG |
| Tambahan D | `searchChatReferences` membocorkan judul project dan perihal surat ke semua sesi | Gate capability (`projects:view`, `surat_masuk:view`, `surat_keluar:view`) + visibilitas | PG |
| QA-I3 | `getBulkInviteOptions` mengembalikan direktori pegawai aktif (dengan email) ke semua sesi | Mengembalikan daftar kosong bila bukan admin dan tidak mengelola project | PG |
| QA-I1 | Menu Duplikat/Template tampil ke owner staff | Server sudah benar (`projects:create` + anggota/admin; template = owner/manager). UI kini menyembunyikan Duplikat tanpa `projects:create`. Template tidak diubah (perilaku existing, tanpa perluasan hak) | kode |
| QA-I2 | `EffectiveAttendancePanel` selalu memanggil `listEffectiveAttendance`; server melempar Forbidden untuk peran tanpa hak laporan | Panel tidak dirender tanpa hak baca; tampil catatan `role="status"`; Clock In/Out tetap | kode; log runtime belum diuji |
| QA-F15 | 3 combobox filter tanpa nama aksesibel | `aria-label` pada ketiganya | kode; axe staging belum |
| QA-F16 | Badge default memakai `text-primary` (4,36:1) | `text-primary-text` (token CP-06) pada `badge.tsx` | kode; axe staging belum |
| QA-F17 | Halaman melempar error generik untuk Forbidden | `/surat-keluar`, `/sertifikat/kegiatan`, `/keuangan/honorarium`, `/projects/[id]` memakai `<AccessDenied />` bila `Forbidden`; aturan RBAC tidak diubah | kode; staging belum |
| QA-F09 | Better Auth menolak Origin host preview unik | `trustedOrigins` menerima hanya `https://$VERCEL_URL` dan `$VERCEL_BRANCH_URL` bila `VERCEL_ENV==='preview'` dan host cocok `*.vercel.app`; tanpa wildcard, tanpa efek di production | 4 unit test; **belum diverifikasi pada preview nyata** |

## 4. Perbandingan query dan sumber daya (diukur pada PostgreSQL lokal; bukan Neon/Vercel)

| Jalur | Sebelum | Sesudah |
|---|---|---|
| `getProjectsReport` | 1 + 3N statement | 1 statement (diuji ≤2) |
| Feed kalender tanpa `projects:view` | query project + milestone dijalankan | dilewati (selisih tepat 2 statement) |
| Feed kalender dengan `projects:view` | jumlah sama | jumlah sama (filter dalam WHERE, tanpa N+1) |
| Pencarian referensi chat | query tanpa gate | query per sumber hanya bila capability ada |

Tanpa polling, cron, dependensi, atau layanan berbayar baru. Cache agenda tetap per pengguna. **Konsumsi Neon CU dan Vercel TIDAK terverifikasi** (endpoint konsumsi Neon 403; log Vercel Hobby 1 jam).

## 5. Bukti pengujian (lokal)

- Vitest penuh: 110 file lulus / 11 dilewati; **899 lulus, 52 dilewati, 0 gagal** (+4 unit baru).
- Integrasi PG lokal sekali pakai (guard aktif, `--no-file-parallelism`): 5 file / **23 tes lulus** (13 lama + 9 isolasi CP-09 + 1 nominal honorarium).
- Nominal honorarium non-nol (fixture sintetis, PG lokal): outstanding 4.300.000 = (1.500.000 + 2.250.000 − 250.000) + 800.000; bulan ini/YTD/total dibayar 1.000.000; batch draft 9.999.999 tidak terhitung. Staging TIDAK dapat di-seed (Neon MCP read-only) → nominal di staging **NOT TESTED**.
- `tsc --noEmit`: hanya 9 error baseline di `leave-workdays.test.ts`, 0 baru. ESLint file berubah: bersih. `git diff --check`: bersih. `npm run build`: sukses.
- Kontrol negatif: tes isolasi CP-09 terhadap kode lama → 8/9 gagal.

## 6. Status AC-01..AC-18

| AC | Status |
|---|---|
| AC-01, 02, 03, 04, 06, 08, 12, 13, 14, 15 | PASS pada bukti CP-07/CP-08E; **regresi pada `4615b55` NOT TESTED di staging** (perubahan UI kecil: badge, aria-label, panel absensi) |
| AC-05 | PARTIAL (tidak berubah) |
| AC-07 | PARTIAL: nominal non-nol terbukti pada SQL lokal; staging NOT TESTED |
| AC-09 | **PASS pada tes PG lokal; konfirmasi staging menunggu preview** — QA-F14 diusulkan CLOSED setelah verifikasi staging |
| AC-10 | PASS (kode: tanpa polling baru) |
| AC-11 | PARTIAL (query dibandingkan; CU/Vercel tak terukur) |
| AC-16 | PASS (tes/typecheck/lint/build lokal) |
| AC-17 | PASS (tanpa dependensi baru) |
| AC-18 | **DISETUJUI PO (2026-12-19)**, dengan catatan commit setelah `0de493c` hanya diuji lokal |

## 7. Berkas berubah

Kode: `src/server/actions/{calendar,project-global,project-core,internal-chat}.ts`, `src/server/auth.ts`, `src/server/lib/{project-visibility,preview-origins}.ts` (baru), `src/lib/forbidden-error.ts` (baru), `src/components/{absensi/AbsensiManager,projects/ProjectDetail,projects/ProjectManager,ui/badge}.tsx`, `src/app/(dashboard)/{projects/[id],surat-keluar,sertifikat/kegiatan,keuangan/honorarium}/page.tsx`.
Tes baru: `cp09-project-isolation-pg.test.ts`, `cp09-honorarium-nominal-pg.test.ts`, `cp09-preview-origins.test.ts`.

## 8. Risiko residual

- Verifikasi staging atas `4615b55` belum dilakukan (preview belum terbentuk); F09 belum terbukti pada host preview.
- D-1 (admin = `isAdmin`); agenda dashboard hanya-anggota termasuk admin.
- `toggleProjectTemplate` tetap owner/manager berdasarkan role project (perilaku existing).
- `bulkAddProjectMembers` memberi pesan berbeda untuk "tidak ditemukan" vs "tidak berhak" (enumerasi ID project, rendah).
- Halaman lain di `src/app` mungkin masih menampilkan error generik untuk Forbidden; hanya halaman temuan yang dipetakan.
- Perangkat fisik NOT TESTED; konsumsi Neon CU/Vercel tidak terukur; log Vercel Hobby 1 jam.
- Fixture CP-08 di staging tidak dihapus (menunggu review independen).

## 9. Rencana rollback

Tanpa migrasi atau perubahan data: `git revert 4615b55` (dan commit dokumentasi) pada branch fitur, push, lalu redeploy preview. Production belum tersentuh sehingga tidak ada yang dikembalikan di sana.


---

## Perubahan kebijakan D-1 (keputusan PO, setelah review Gemini)

PO (13 pengguna, tidak ada project yang perlu dirahasiakan) memutuskan: **siapa pun yang memegang `projects:view` boleh MEMBACA semua project, hanya baca.** Ini menggantikan D-1 awal ("hanya anggota dan admin").

- Baca terbuka untuk pemegang `projects:view`: daftar project, detail, anggota, tugas, milestone, anggaran/pengeluaran, timesheet, berkas, komentar, aktivitas, integrasi (honorarium/invoice/sertifikat), laporan/timesheet global, daftar tugas saya, pencarian chat, kalender, ringkasan project di modul PPL, dan unduh berkas project.
- Tulis tetap berbasis peran project (owner/manager/member) atau admin. Non-anggota pemegang `projects:view` menerima peran "viewer" dan ditolak pada semua aksi tulis (`requireProjectMember`/`requireProjectRole`).
- Tidak berubah: agenda pribadi hanya untuk pemiliknya; agenda dashboard tetap per anggota; update/hapus agenda hanya untuk agenda manual; auth pada server action; pembatasan kolom QR publik; pelepasan penugasan saat anggota dikeluarkan.
- Implementasi: `requireProjectViewer` (`_project-shared.ts`) dipakai hanya pada fungsi `list*`/`get*` (dijaga `cp09-project-viewer-guard.test.ts`); `projectVisibilityCondition` dihapus. UI: aksi tulis tetap tampil bagi viewer tetapi ditolak server (belum disembunyikan; perapihan UI opsional).
- Bukti lokal: tsc, ESLint, Vitest dan PG lokal (33/33, termasuk viewer membaca detail dan ditolak menulis). **Tidak diuji di Preview/staging** (keputusan PO terkait kuota Vercel).

### Uji manual lokal akun staff (dilaporkan PO, 2026-12-19)

PO menguji di DB development lokal dengan akun role staff non-admin yang memegang `projects:view` dan bukan anggota project: baca project terbuka, aksi tulis ditolak. Hasil: **lulus** (dilaporkan PO; tidak diverifikasi langsung oleh pelaksana remediasi). Tidak diuji di Preview/staging.
