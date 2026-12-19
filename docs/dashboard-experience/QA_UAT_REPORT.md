# ARKA Dashboard Experience 2.0 — QA & UAT Report (independen)

Commit diuji: `a444f3e39e89c8feda640ec384d1b9bcc060e282` (branch `refactor/dashboard-experience`). Staging: `https://arka-iai-jakarta-dashboard-a444f3e.vercel.app` (Neon `arka-pengembangan`).

**Batas peran.** Tidak ada perbaikan kode yang dilakukan; semua temuan dilaporkan untuk ChatGPT dan PO. Tidak ada merge ke `main`, tidak ada perubahan production/Vercel/schema Neon/kredensial. Penguji adalah agent AI yang juga pernah mengerjakan DV-01..06 (konflik independensi); QA ini menjalankan ulang bukti secara mandiri pada commit akhir dan mencari skenario baru, tetapi review manusia tetap disarankan.

Legenda: **PASS**, **FAIL**, **PARTIAL**, **BLOCKED** (tidak dapat dijalankan karena akses/lingkungan), **NOT TESTED**.

## 1. Ringkasan eksekutif

**Rekomendasi: NO-GO untuk production saat ini; CONDITIONAL GO untuk melanjutkan UAT staging oleh manusia setelah akses disediakan.**
Alasan: (1) seluruh pengujian pada staging **BLOCKED**: deployment dilindungi Vercel Authentication (SSO) dan saya tidak diberi akun uji maupun bypass token; saya tidak mencoba menembusnya. (2) Ditemukan satu regresi nyata yang diperkenalkan `a444f3e` (QA-F01). (3) Kontras Solarized di sidebar masih FAIL (2,1:1). (4) Tidak ada bukti perangkat fisik/PWA standalone. Kode dan hasil lokal sendiri solid: 885 lulus/0 gagal, 12/12 integrasi SQL pada PostgreSQL lokal disposable, 0 overflow di 8 viewport.

## 2. Lingkup dan lingkungan uji

| Lingkungan | Dipakai untuk | Catatan |
|---|---|---|
| Staging Vercel | hanya `GET` tanpa autentikasi pada `/`, `/dashboard`, `/login`, `/manifest.webmanifest`, `/sw.js` | Semua → HTTP 302 ke `vercel.com/sso-api` ("Protected by Vercel Authentication"). Tidak ada akun/bypass → **BLOCKED**. Host diizinkan lewat persetujuan pengguna di environment sesi. |
| Neon staging | **tidak disentuh** | Sesuai batasan; tes integrasi tidak dijalankan di sana. |
| PostgreSQL 16 lokal disposable (`arka_dv06_test`, 127.0.0.1:54329) | 12 tes integrasi, probe QA | Schema dari `drizzle-kit push` ke DB lokal itu. Guard baru diverifikasi menolak URL non-lokal. |
| Chromium headless (Playwright) + halaman uji lokal berdata sintetis (komponen asli, tanpa DB/auth) | viewport, tema, kontras, target sentuh, DnD, reduced motion, offline sintetis | **Emulasi**, bukan perangkat fisik, bukan staging. Halaman uji dihapus setelah dipakai (tidak di-commit sebagai route). |

## 3. Hasil gate otomatis (dijalankan ulang oleh QA)

| Gate | Hasil |
|---|---|
| Vitest penuh | **885 lulus / 41 dilewati / 0 gagal** (107 file lulus, 9 dilewati) — cocok dengan klaim ChatGPT |
| Integrasi PostgreSQL lokal (guard baru, `DV06_ALLOW_DESTRUCTIVE_TESTS=1`, `--no-file-parallelism`) | **12/12 lulus** |
| Guard: URL host `neon.tech` + consent | ditolak dengan error guard (**PASS**, tes negatif) |
| `tsc --noEmit` | 9 error baseline di `leave-workdays.test.ts`, 0 baru |
| ESLint `src` | 1 error + 13 warning pra-ada (sama dengan `main`) |
| `git diff --check` | bersih |
| `npm run build` | **tidak dijalankan ulang oleh QA** pada `a444f3e` (NOT TESTED; mengandalkan klaim ChatGPT). Build sebelumnya (`7b65756`) sukses. |

## 4. Matriks Acceptance Criteria AC-01..AC-18

| ID | Status | Bukti aktual | Yang belum |
|---|---|---|---|
| AC-01 | **PASS (lokal)** | 24 kombinasi viewport/skenario di halaman uji: tanpa kolom kosong/overflow. | Staging BLOCKED. |
| AC-02 | **PARTIAL** | SQL nyata lokal: simpan→baca ulang urutan/visibilitas; DnD keyboard dan mouse mengubah urutan di 390 dan 1280. | Klik simpan→reload pada staging dengan sesi nyata: BLOCKED. Drag sentuh nyata: NOT TESTED. |
| AC-03 | **PARTIAL** | Integrasi: page dengan 1 widget tampil hanya menjalankan query widget itu (7 statement); simpan widget di luar capability ditolak. | UI staging BLOCKED. |
| AC-04 | **PARTIAL** | 14 tes kartu + tangkapan layar state clock in/done (emulasi). | GPS/izin lokasi nyata, clock in/out di staging: BLOCKED/NOT TESTED. |
| AC-05 | **PARTIAL** | Tes absensi hijau (885/0); tidak ada perubahan `absensi-clock.ts` pada branch. Tes tetap berbasis mock. | Transaksi/concurrency DB nyata, shift malam: NOT TESTED. |
| AC-06 | **PARTIAL** | Query unread dijalankan pada SQL lokal tanpa error. | Angka pada data nyata/staging: BLOCKED. |
| AC-07 | **PARTIAL** | Tab kepegawaian dieksekusi pada SQL lokal (DB kosong). | Keakuratan angka: BLOCKED. |
| AC-08 | **PASS (unit)** | Tes unit per capability hijau. | Per akun staging: BLOCKED. |
| AC-09 | **PARTIAL** | SQL lokal: tanpa `calendar:view` agenda kosong; event privat user lain tidak bocor; 7 tab ditolak untuk pegawai tanpa capability. Auth dan cache dimock. | Isolasi dengan sesi Better Auth nyata dan akun berbeda di staging: BLOCKED. |
| AC-10 | **PASS (tinjauan kode+unit)** | Hanya tick lokal 1 dtk; resume ber-cooldown 60 dtk; tidak ada polling DB baru. | Pemantauan trafik staging: NOT TESTED. |
| AC-11 | **PARTIAL** | Project-centric 9→3. Ringkasan 15 statement (Super Admin, DB kosong), 8 untuk pegawai. | Latensi dan jumlah query di Neon/Vercel: BLOCKED. |
| AC-12 | **PASS (emulasi)** | 8 viewport (320–1440) × 3 skenario: 0 overflow, 0 tabrakan bottom-nav/banner PWA/chat. | Perangkat fisik NOT TESTED. |
| AC-13 | **PARTIAL / FAIL sebagian** | 12 preset dirender; konten dashboard 390px: 11/12 tema 0 pelanggaran axe; Midnight 1 (4,4:1, avatar Header). **Solarized 1280px: 19 pelanggaran, terburuk 2,1:1 pada sidebar (QA-F02).** | WCAG penuh NOT TESTED. |
| AC-14 | **PARTIAL** | Unit controller (offline/resume/midnight) + emulasi offline: halaman termuat utuh, reload offline gagal (tidak ada halaman offline). | PWA standalone, safe-area, service worker pada staging, perangkat: BLOCKED/NOT TESTED. |
| AC-15 | **PASS (lokal)** | Unit urutan lama + SQL nyata simpan parsial. | — |
| AC-16 | **PASS (dengan baseline)** | Lihat §3; build tidak diulang QA. | Build ulang. |
| AC-17 | **PASS** | Tidak ada dependency/layanan baru (`pg` sudah ada). | — |
| AC-18 | **PENDING** | Menunggu PO; UAT staging belum terlaksana. | — |

## 5. Hasil per penugasan

| # | Penugasan | Status | Catatan |
|---|---|---|---|
| 1 | Baca 4 dokumen | **PASS** | Ditemukan klaim yang perlu dibaca hati-hati: FINAL_REPORT/HANDOVER mencatat "tes SQL multi-hari belum dijalankan" — kini sudah dijalankan (12/12). |
| 2 | Verifikasi AC-01..18 | lihat §4 | |
| 3 | Akun berbeda capability, isolasi data | **BLOCKED** (staging); **PARTIAL** (SQL lokal dengan auth dimock) | |
| 4 | Kartu absensi, GPS, offline, resume, ganti tanggal WIB | **PARTIAL** (unit + emulasi) | GPS nyata/perangkat NOT TESTED |
| 5 | Personalisasi, DnD, persistensi | **PARTIAL** | lihat AC-02 |
| 6 | Agenda multi-hari, unread, statistik, aksi cepat | **PARTIAL / FAIL sebagian** | QA-F01 |
| 7 | 8 viewport × 12 tema, kontras Solarized & Midnight | **PARTIAL** | Solarized 390px: 0 pelanggaran (badge OK). Solarized 1280px sidebar 2,1–2,9:1 FAIL. Midnight 390px: 1 (4,4:1 avatar Header putih/primary), 1280px sidebar 3,6–4,1:1 |
| 8 | Performa/cache/query | **PARTIAL** | Hitung statement lokal; Neon/Vercel BLOCKED; tanpa load test |
| 9 | 12 tes integrasi PG lokal | **PASS** | 12/12, guard bekerja |
| 10 | Klasifikasi jujur | — | Dokumen ini |

## 6. Temuan

| ID | Sev | Judul | Bukti | Rekomendasi |
|---|---|---|---|---|
| **QA-F01** | **P2** | **Regresi `a444f3e`: Event Mendatang kehilangan agenda yang mulai besok/H+2 bila satu sumber punya ≥40 agenda multi-hari yang sedang berlangsung** | Probe SQL lokal (`qa-uat/qa-probe-agenda-starvation.test.ts.txt`): 45 kalender multi-hari (mulai H−2, selesai H+3) + "MULAI-BESOK" + "MULAI-H2". Dengan `a444f3e`: `upcoming` 10 item, **tidak memuat MULAI-BESOK dan MULAI-H2**. Dengan `7b65756` (kode sebelum remediasi): MULAI-BESOK **ada**. Volume normal (12 multi-hari): benar pada kedua versi. | Pertimbangkan query lanjutan yang memprioritaskan agenda yang *mulai* besok..H+7 (kuota terpisah dari yang sedang berlangsung), atau urutan berdasarkan tanggal mulai ≥ besok lebih dahulu; tambahkan tes regresi ≥40 multi-hari. Dampak nyata bergantung volume cuti/kalender bersamaan (≥40 dalam satu sumber, mis. approver cuti akhir tahun). |
| **QA-F02** | **P2** | Kontras sidebar Solarized 2,1–2,9:1 (teks `/55`, item aktif, `kbd`, judul seksi) di 1280px; Midnight 3,6–4,1:1 judul seksi/`opacity-75` | `themes-axe-a444f3e.json`; tangkapan `screenshots/theme-solarized-1280.png` | Tugas modul layout; sudah diketahui (R-04) tetapi Solarized sidebar tergolong buruk. |
| QA-F03 | P3 | Midnight 390px: teks putih di atas primary 4,4:1 (avatar Header, < 4,5) | axe 390px | Sesuaikan `--primary-foreground` atau primary Midnight. |
| QA-F04 | P2 | Staging dilindungi Vercel Authentication; tidak ada akun uji/bypass yang diberikan → UAT berbasis akun tidak dapat dijalankan | `curl` tanpa auth: 302 ke `vercel.com/sso-api` untuk semua path | PO menyediakan akun uji per peran dan cara akses (bypass token atau akun Vercel) melalui jalur aman. |
| QA-F05 | P3 | Kontrol Simpan/Reset drawer personalisasi 44px di mobile tetapi 32px pada desktop non-sentuh | ukuran terukur 44 vs 32 | Dapat diterima (pointer halus); catat. |
| QA-F06 | P3 | Reload saat offline menampilkan error browser (tanpa halaman offline) | `ERR_INTERNET_DISCONNECTED` | Keputusan produk (R-08). |
| QA-F07 | P3 | Dokumen: FINAL_REPORT §4/§9 masih memuat angka historis `7b65756` bersama §12; tidak ada klaim palsu tetapi pembaca dapat bingung (mis. "11 tes" vs 12 kini) | Dokumen | Rapikan setelah UAT. |
| QA-F08 | Info | Build `a444f3e` tidak diverifikasi ulang oleh QA | — | Jalankan di CI/preview (deployment staging yang ada berhasil di-deploy, tetapi isinya tidak dapat diakses QA). |

Tidak ada temuan P0. Tidak ada P1 yang terbukti selain pemblokiran akses (QA-F04) yang menghalangi sebagian besar UAT.

## 7. Hasil teknis rinci

**Viewport (emulasi Chromium).** 320, 360, 390, 414, 768, 1024, 1280, 1440 × (staff+clock in+banner PWA terpasang, admin+clock selesai, staff data kosong tanpa wajib absen): overflow 0, tabrakan fixed 0. Konten dashboard pada 1024 dan 1180 (sentuh): 0 target <44px; di bawah 1024: semua ≥44px kecuali skip-link tersembunyi. Berkas: `qa-uat/viewport-matrix-a444f3e.json`, `qa-uat/screenshots/after-*.png`.

**Tema.** Axe `color-contrast` pada 12 preset × {390, 1280}: konten dashboard 390px 0 pelanggaran pada 11 tema, Midnight 1. Pada 1280px sisa terutama sidebar/header (modul layout bersama): ocean 7, emerald 6, violet 4, rose 4, amber 6, teal 6, indigo 4, solarized 19, pine 4, kimbie 4, midnight 5, obsidian 4. Tangkapan layar: `qa-uat/screenshots/theme-*.png`. Axe bukan audit WCAG penuh.

**Reduced motion.** Dengan `prefers-reduced-motion: reduce`: 0 animasi CSS aktif pada konten (emulasi).

**Offline/resume.** `setOffline(true)` + event sintetis `visibilitychange`/`focus`/`online`: 5 widget tetap, tanpa overflow; reload offline gagal. Resume dari background pada perangkat nyata NOT TESTED.

**Statement SQL (PostgreSQL lokal, DB hampir kosong, cache dimock).** Project-centric 3; Ringkasan pegawai 8; Ringkasan Super Admin 15; per tab Super Admin: persuratan 5, kepegawaian 5, sertifikat 4, keuangan 3, ujian 4, analitik 11; 45 agenda hari ini + 1 besok: 10 statement. Waktu lokal bukan indikasi latensi Neon.

## 8. Checklist UAT yang masih terbuka (butuh PO/akun)

- [ ] Akses staging + akun uji per peran (pegawai biasa, approver cuti, admin persuratan, bendahara, Super Admin) — QA-F04.
- [ ] Isolasi data: event privat, cuti orang lain, cabut capability → muatan berikutnya.
- [ ] Persistensi preferensi dan DnD sentuh pada perangkat nyata.
- [ ] Clock in/out dengan GPS nyata (WFO/WFH/dinas luar), di luar radius, offline, resume dari background, lewat 00:00 WIB.
- [ ] PWA standalone iOS/Android, safe-area, service worker pada staging.
- [ ] Ukur statement dan p50/p95 di Neon/Vercel (tanpa load test agresif); bandingkan dengan `main`.
- [ ] Putuskan QA-F01 (agenda), QA-F02/F03 (kontras), dan persetujuan merge.

## 9. Not tested (ringkas)

Seluruh pengujian pada staging (BLOCKED); perangkat fisik; Safari/WebKit/Firefox; PWA standalone; GPS nyata; sesi Better Auth nyata; drag sentuh nyata; angka metrik pada data nyata; latensi Neon/Vercel; WCAG penuh/pembaca layar; `npm run build` pada `a444f3e`.

## 10. Rekomendasi akhir

**NO-GO production.** **CONDITIONAL GO** untuk UAT staging oleh manusia dengan syarat: akses/akun diberikan (QA-F04), PO memutuskan QA-F01 dan kontras sidebar (QA-F02), dan semua butir BLOCKED/NOT TESTED di §8 dijalankan. Menunggu review ChatGPT dan persetujuan PO sebelum tindakan berikutnya; saya tidak memperbaiki temuan.
