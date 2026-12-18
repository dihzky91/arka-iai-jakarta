# ARKA Dashboard Experience 2.0 — CP-07 Independent Staging QA/UAT

- Commit diuji: `19d96c38edeaeb53b4277b26c70b464f3b6d0160` (preview Vercel `dpl_3BLNiDnYpV52dSG2Fu9dRNNqzkH7`, READY).
- Penguji: Claude (Independent QA). Tanggal: 2026-12-18.
- Batasan dipatuhi: tidak menyentuh production, tidak mengubah source code, tidak ada mutasi data staging, tidak merge ke main, tidak ada kredensial/token di Git.
- **Status keseluruhan: UAT terautentikasi BELUM DAPAT dilakukan — kredensial lima akun sintetis tidak diterima QA.** Semua yang butuh login ditandai BLOCKED, bukan PASS.

## 1. Akses staging
- Host unik commit (`arka-iai-jakarta-m1dbcc8a0-…vercel.app`) dilindungi Vercel Authentication; dapat dibuka QA lewat share link Vercel yang disetujui PO (token tidak dicatat di repo).
- **Temuan baru QA-F09 (P2, konfigurasi staging):** di host unik commit, login (kredensial apa pun) ditolak Better Auth dengan **"Invalid origin"** karena origin tidak ada di `trustedOrigins`/`BETTER_AUTH_URL`. Login hanya berfungsi di alias `arka-iai-jakarta-dashboard-a444f3e.vercel.app` (alias ini kini juga menunjuk ke deployment `19d96c3`; kredensial salah di sana menghasilkan pesan generik "Invalid email or password"). UAT harus memakai alias tersebut; alias branch `…git-refact-f84491…` belum diuji.
- QA-F04: **akses SSO teratasi** (share link), **akun uji: BLOCKED** (belum diterima).

## 2. Gate lokal di `19d96c3` (dijalankan QA)
| Gate | Hasil |
|---|---|
| Vitest penuh | 886 pass / 42 skipped / 0 failed (107 file pass, 9 skipped) |
| PG integrasi (DB lokal disposable, guard aktif, `--no-file-parallelism`) | 13/13 pass (termasuk probe baru ChatGPT) |
| Probe QA-F01 milik QA (45 event multi-hari + MULAI-BESOK/MULAI-H2) | 2/2 **pass** (sebelumnya gagal di `a444f3e`) |
| `tsc --noEmit` | 9 error TS2345 historis di `leave-workdays.test.ts`, 0 baru |
| ESLint, `npm run build` | **NOT RUN** pada putaran ini |

## 3. Re-verifikasi temuan
| ID | Status | Bukti |
|---|---|---|
| QA-F01 agenda starvation | **CLOSED (lokal)** | Probe QA pass; bukti staging dengan data tinggi: NOT TESTED (butuh login). |
| QA-F02 kontras sidebar Solarized/Midnight 1280px | **CLOSED (harness lokal)** | axe color-contrast 0 pelanggaran pada 12 tema × (390, 1280) = 24 kombinasi, termasuk sidebar. `qa-uat/themes-axe-19d96c3.json`. Pada staging nyata: NOT TESTED. |
| QA-F03 Midnight 390px avatar Header | **CLOSED (harness lokal)** | 0 pelanggaran Midnight 390px. |
| QA-F04 akses staging | **PARTIAL** | SSO tertembus via share link; login/akun: BLOCKED; lihat QA-F09. |

## 4. Hasil uji lain
- Matriks viewport 8 (320–1440) × 3 skenario di harness lokal: 0 overflow, 0 tabrakan, 0 pelanggaran axe (`qa-uat/viewport-matrix-19d96c3.json`). Emulasi browser, bukan perangkat fisik.
- Drag-and-drop pengaturan widget (keyboard/mouse), reduced motion, offline pada halaman termuat: perilaku sama seperti putaran sebelumnya. **Reload saat offline tetap gagal (ERR_INTERNET_DISCONNECTED) — risiko terbuka, sesuai CP07_REMEDIATION.**
- Staging tanpa login (Playwright): `/dashboard`, `/kalender`, `/admin` dialihkan ke `/login?redirect=…`; halaman uji harness `/dv05-harness` tidak tersedia di staging (dialihkan ke login); halaman login 0 pelanggaran axe dan tanpa overflow di 320/390/768/1280; login salah menghasilkan pesan generik. Header: HSTS ada, `cache-control: no-store`; `x-frame-options`, `x-content-type-options`, CSP, `referrer-policy` tidak terlihat pada respons `/login` (catatan P3, perlu konfirmasi apakah diatur di tempat lain).

## 5. BLOCKED / NOT TESTED (butuh lima akun sintetis)
Login per peran, RBAC dan isolasi data lintas akun, simpan preferensi + persistensi reload di staging, kartu absensi/GPS/clock in-out nyata, pergantian tanggal WIB, agenda volume tinggi di staging, konsumsi Neon/Vercel akibat penggunaan nyata, 8 viewport × 12 tema pada staging terautentikasi, perangkat fisik.

## 6. Matriks AC (berdasarkan bukti nyata)
Tidak ada AC yang dinaikkan menjadi PASS staging. Perubahan dari laporan `a444f3e`: **AC-13 → PASS (harness lokal), staging NOT TESTED** (QA-F02/F03 tertutup di harness). AC-01..12, 14 tetap seperti laporan sebelumnya (PASS lokal/PARTIAL/BLOCKED); AC-09 dan AC-08 per akun: BLOCKED; AC-14: PARTIAL (offline reload gagal); AC-18: PENDING.

## 7. Rekomendasi
**NO-GO untuk production (tetap HOLD). CONDITIONAL GO untuk melanjutkan UAT staging** dengan syarat: (1) PO/ChatGPT menyerahkan kredensial lima akun lewat kanal aman (bukan Git) dan menegaskan alias login yang dipakai; (2) QA-F09 diselesaikan atau didokumentasikan; (3) QA mengulang bagian §5 dan menyerahkan laporan terautentikasi.
