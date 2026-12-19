# ARKA Dashboard Experience 2.0 — FINAL_REPORT (CP-06 / DV-06)

Branch `refactor/dashboard-experience`, dasar verifikasi `f56b5b0` (CP-05) + perubahan DV-06 pada commit ini. Baseline pembanding: `main` = `5fc59cd`.

**Catatan independensi.** Audit ini dikerjakan oleh agent yang sama dengan implementernya DV-01..05. Hasilnya adalah verifikasi teknis yang dapat diulang (perintah dan artefak dicantumkan), bukan pengganti review manusia/Codex. Mohon review independen memverifikasi ulang butir bertanda **PARTIAL** dan seluruh "Belum diuji".

## 1. Rekomendasi

**GO bersyarat untuk deploy ke preview staging (Neon `arka-pengembangan`) dan UAT. HOLD untuk production.**

Alasan GO bersyarat ke staging: hasil historis CP-06 menunjukkan SQL dashboard valid pada PostgreSQL lokal, RBAC/privasi pada predikat SQL, dan bundle turun 39%. Auth dan next/cache dimock; runtime session, shared cache, dan latensi Neon belum diverifikasi. Remediasi independen setelah CP-06 dicatat pada §12.
Syarat sebelum production (lihat §5): (1) UAT perangkat fisik iOS/Android + PWA standalone; (2) remediasi empat tes absensi (selesai pada §12); (3) pengukuran latensi dan statement di Neon staging, karena pemuatan Ringkasan Super Admin aktual belum punya baseline pembanding (lihat §4); (4) keputusan PO atas sisa kontras sidebar dan residual agenda >40 baris/sumber; (5) persetujuan PO untuk merge — tidak ada merge ke `main` yang dilakukan.

## 2. Acceptance Criteria AC-01 s.d. AC-18

Legenda: **PASS** = diuji dan lulus pada cakupan yang disebut; **PARTIAL** = sebagian diuji; **PENDING** = butuh pihak/lingkungan lain. "SQL nyata" = PostgreSQL 16 lokal sementara (bukan Neon).

| ID | Status | Bukti dan batasan |
|---|---|---|
| AC-01 Tanpa kolom kosong | **PASS** | Grid `auto-fit`; 24 kombinasi viewport/skenario tanpa kolom kosong pada harness; unit `dashboard-dv03-grid`. Batas: data sintetis. |
| AC-02 Urutan bertahan setelah simpan+reload | **PASS (SQL nyata + unit)** | Integrasi: simpan→baca ulang urutan/visibilitas, simpan parsial mempertahankan widget lain; page membaca preferensi. Belum diuji: klik UI → reload pada aplikasi dengan sesi Better Auth nyata. |
| AC-03 Visibilitas sesuai preferensi | **PASS (SQL nyata + unit)** | Page dengan 1 widget tampil hanya menjalankan query widget itu (7 statement). Aturan `clock_in_out` alwaysVisible diuji unit (CP03-REV-01). |
| AC-04 Kartu absensi adaptif | **PASS (unit + browser emulasi)** | 14 state `dashboard-attendance-card.test.tsx`; tangkapan layar state clock in/done/none. Belum diuji: GPS/jaringan perangkat nyata. |
| AC-05 Tanpa regresi logika absensi | **PARTIAL** | `absensi-clock.ts` dan `attendance-schedule.ts` identik dengan `main` (`git diff 5fc59cd HEAD` kosong); hanya UI yang diekstrak ke controller (+ tes). Empat tes inti absensi yang gagal pada CP-06 telah diperbaiki dan lulus pada level mock (§12); perangkat/DB nyata masih terbuka. |
| AC-06 Unread announcements aktual | **PASS** | Unit + query `countUnreadAnnouncements` dijalankan pada SQL nyata (tab Ringkasan Super Admin). |
| AC-07 Statistik kepegawaian konsisten | **PASS (unit + SQL valid)** | Unit effective attendance; tab kepegawaian dieksekusi pada SQL nyata (DB kosong, hanya validitas SQL; keakuratan angka pada data nyata belum diuji). |
| AC-08 Aksi Cepat sesuai capability | **PASS** | Unit per capability. |
| AC-09 Tanpa data di luar scope RBAC | **PASS (unit + SQL nyata)** | Tanpa `calendar:view` → agenda kosong dan 0 query agenda; event privat pengguna lain tidak bocor; 7 tab ditolak untuk pegawai tanpa capability (jatuh ke Ringkasan); preferensi widget di luar capability ditolak server. |
| AC-10 Tanpa polling DB agresif | **PASS** | Satu-satunya interval adalah tick jam lokal 1 detik tanpa DB; refresh resume ber-cooldown 60 dtk, dedup in-flight (unit controller). |
| AC-11 Query project-centric lebih efisien | **PARTIAL** | Project-centric 9 → 3 statement (PASS). Benchmark langsung fungsi project-centric: pegawai projects+calendar 9 → 8; konfigurasi akses Super Admin sintetis 9 → 14. Page Super Admin aktual memakai jalur role-based; 15 statement sesudah, baseline page belum diukur. Mitigasi: paralel, ter-cache 120 dtk, selective fetching. Latensi di Neon belum diukur. |
| AC-12 Tanpa overflow horizontal pada 320px | **PASS (emulasi Chromium)** | 8 viewport × 3 skenario = 24 kombinasi, 0 overflow, 0 tabrakan. Bukan perangkat fisik. |
| AC-13 Dark mode & 12 preset tetap bekerja | **PARTIAL** | 12 preset dirender (kelas `dark` pada 4 preset gelap), tanpa kerusakan tata letak. Kontras: konten dashboard 0 pelanggaran axe di 390px pada 10 dari 12 tema; sisa: solarized badge 4,31:1 dan midnight teks putih/primary 4,4:1 (marginal). Sidebar/header (modul layout bersama) masih 4–21 temuan di 1280px. Axe ≠ audit WCAG penuh. |
| AC-14 PWA tanpa regresi | **PARTIAL** | Tinjauan statis (§7) + unit + emulasi offline/resume. Standalone nyata, safe-area nyata, perangkat fisik: belum diuji. |
| AC-15 Preferensi lama kompatibel | **PASS** | Unit (urutan lama searah registry, CP03-REV-03) + SQL nyata (simpan parsial; baris tak dikenal tidak merusak). |
| AC-16 Typecheck, lint, test, build | **PASS dengan baseline terdokumentasi** | tsc: 9 TS2345 baseline di `leave-workdays.test.ts` (identik di `main`), 0 baru. ESLint seluruh `src`: 1 error `no-control-regex` di `attendance-workbook.ts` + 13 warning `<img>`, identik di `main`; 0 pada berkas yang diubah. Build sukses. Vitest historis CP-06 873 lulus / 4 gagal baseline (§6); empat kegagalan ditutup pada remediasi (§12, TEST_REPORT). |
| AC-17 Tanpa biaya layanan baru | **PASS** | 0 dependency baru (`pg` sudah di `package.json`), 0 layanan, 0 migrasi pada DB bersama. Schema hanya didorong ke DB lokal sementara. |
| AC-18 Staging & UAT disetujui sebelum production | **DISETUJUI PO (2026-12-19)** | Persetujuan PO disampaikan di sesi kerja (PO-04). Catatan: PO menyetujui dengan mengetahui bahwa commit setelah `0de493c` tidak diuji di Preview/staging, hanya lokal (tes otomatis + uji manual akun staff). |

## 3. Audit DV-01 s.d. DV-05 (ringkas)

| Area | Hasil |
|---|---|
| Logika absensi | `absensi-clock.ts`/`attendance-schedule.ts` tidak berubah dibanding `main`. `ClockInOutCard` dipecah menjadi controller + parts; perilaku resume/offline/midnight tercakup tes controller (5 tes) dan kartu (14 tes). |
| RBAC | Scope agenda per modul independen (`saldo_cuti:view_all`/`absensi:report_all` tidak membuka agenda); gerbang tab; simpan preferensi memvalidasi capability, Zod strict, dan batas jumlah. Diverifikasi pada SQL nyata. |
| Privasi | Event privat user lain tidak bocor; payload agenda kosong tanpa `calendar:view`. Cache `unstable_cache` global (sertifikat/keuangan/ujian/recent surat) hanya dibaca setelah gerbang capability di `getRoleDashboardData`. |
| Cache scoped | Kunci agenda memuat `userId`, tanggal WIB, signature scope, scope, lebar jendela; cabut capability mengubah kunci. Invalidasi (11+ aksi, Semnas webhook via `revalidateTag`) diuji unit/runtime (CP04B-REV-01). Tidak ada perubahan baru DV-06 pada logika ini. |
| Preferensi lama | Lihat AC-15. |
| Tanggal WIB | Kunci cache memakai tanggal WIB; tes tanggal agenda kini deterministik, termasuk pergantian tahun (§8). |

## 4. Perbandingan performa sebelum/sesudah

Pengukuran dijalankan dengan berkas bench yang sama (`src/__tests__/integration/dashboard-dv06-bench.test.ts`) pada `main` (5fc59cd) dan HEAD, PostgreSQL lokal, 20 iterasi, cache dimatikan (identitas). Waktu DB lokal ≈ ms dan **bukan** indikasi latensi Neon; metrik yang bermakna adalah jumlah statement.

| Metrik | `main` | HEAD | Catatan |
|---|---|---|---|
| Statement project-centric (saja) | 9 | 3 | AC-11 |
| Ringkasan pegawai projects+calendar (project-centric+agenda) | 9 | 8 | median 2,8–2,9 ms vs 3,1–3,3 ms (lokal; selisih kecil, tidak signifikan) |
| Panggilan langsung `getProjectCentricData` dengan `BENCH_SU=1` (akses Super Admin sintetis) | 9 | **14** | bukan jalur page Super Admin, karena page memakai role-based; cache dimock |
| 45 agenda hari ini + 1 besok | n/a (besok hilang) | 10 statement, 8 ms | REV-02 terbukti pada SQL nyata |
| Ringkasan dengan 1 widget tampil | 9 (tetap) | 7 | selective fetching |
| Statement per tab Super Admin (DB kosong) | — | ringkasan 15, persuratan 5, kepegawaian 5, sertifikat 4, keuangan 3, ujian 4, analitik 11 | tab non-Ringkasan tidak memuat project-centric/preferensi |
| Bundle `/dashboard` (union chunk klien) | 1.097.806 B (riwayat) / 666.513 (CP-04A) | **669.304 B**, 17 chunk, 0 chunk `recharts` | −39% dari riwayat; +2,8 KB dari CP-04A (MotionConfig, token) |

Keterbatasan: DB lokal kosong/berbeban kecil; tidak ada `EXPLAIN` pada data volume produksi; ukuran bundle dihitung dari manifest klien, bukan Lighthouse/Web Vitals.

## 5. Daftar risiko tersisa

| ID | Severity | Risiko | Rekomendasi |
|---|---|---|---|
| R-01 | **Ditutup (unit)** | 4 tes inti absensi yang gagal pada CP-06 sekarang lulus dengan fixture yang disesuaikan; kode produksi tidak berubah. | UAT perangkat dan verifikasi transaksi DB nyata tetap terbuka. |
| R-02 | **P1** | Belum ada uji perangkat fisik iOS/Android dan PWA standalone/safe-area. | UAT perangkat sebelum production. |
| R-03 | P2 | Benchmark fungsi sintetis 14 vs 9; page Super Admin 15 sesudah, baseline page belum diukur; latensi Neon belum diukur. | Ukur di staging (p50/p95), pertimbangkan menaikkan `revalidate` atau melewatkan sumber kosong bila melebihi anggaran. |
| R-04 | P2 | Sidebar/header (layout bersama) kontras rendah di beberapa tema (teks `/55`, `kbd`, judul seksi) dan target 29–35px pada tablet sentuh ≥1024px. | Tugas terpisah modul layout: `pointer-coarse:min-h-[44px]` pada item sidebar, naikkan opasitas teks. |
| R-05 | P2 | Teks aksen kecil pada 2 kasus marginal (solarized badge 4,31:1; midnight putih/primary 4,4:1) pada CP-06. Badge disesuaikan; hasil axe ulang belum ada. | Keputusan desain: sesuaikan `--primary` midnight atau token solarized. |
| R-06 | P3 | Residual agenda: bila satu sumber memiliki >40 baris aktif hari ini, daftar hanya memuat 40 pertama (urut tanggal mulai) dan hitungan menjadi "N+" (batas bawah, ditampilkan jujur). Query lanjutan kini mencakup overlap multi-hari (§12), dengan batas 40 baris per sumber. Widget hanya menampilkan 8 item, jadi dampak utamanya hitungan tidak eksak. | Terima untuk UAT; opsi: `COUNT(*)` per sumber penuh bila PO menginginkan angka pasti. |
| R-07 | P3 | Controller absensi: `calendarDate` diperbarui di awal refresh; jika refresh gagal saat pergantian hari, penyegaran berikutnya menunggu resume/tick berikutnya. | Catat; ulangi saat refresh berhasil. |
| R-08 | P3 | Tanpa fallback halaman offline (SW hanya cache ikon; rute network-only). Itu aman untuk privasi, tetapi memuat ulang saat offline menampilkan error browser. | Keputusan produk. |
| R-09 | P3 | `theme_color` manifest dan meta tetap `#0f4c81` untuk semua tema; manifest `orientation: portrait`. | Catat untuk PWA polish. |
| R-10 | P3 | Pra-ada di `main`: `getStatistikUjianInternal` memakai jam server lokal untuk batas bulan/minggu (selisih WIB pada 00:00–07:00 tanggal 1) dan cache ujian tidak berkunci tanggal. | Di luar lingkup dashboard; laporkan ke pemilik modul ujian. |
| R-11 | P3 | ESLint `no-control-regex` pada `attendance-workbook.ts` (pra-ada). | Perbaiki terpisah. |
| R-12 | Info | Self-review oleh agent implementer. | Review Codex/ChatGPT atas butir PARTIAL. |

## 6. Audit sembilan kegagalan baseline

Seluruhnya gagal identik di `main` (`5fc59cd`, diuji pada worktree bersih) → **bukan regresi branch**. Penyebab: tes tertinggal dari kode produksi (mock tidak mengikuti perubahan implementasi); bukan flaky maupun bergantung jam (tes memakai fake timers tetap 2026-12-10).

| # | Tes | Akar masalah | Tindakan |
|---|---|---|---|
| 1–2 | `cuti-files` ×2 | Route `files/[...path]` kini lebih dulu memeriksa `absenceReports`; mock `limit` tunggal menghabiskan jawaban lampiran. | **Diperbaiki** dengan mock per-tabel; assertion tidak diubah. |
| 3 | `phase2-review-fixes` F2-REV-02 | Mock `users.where()` tak memiliki `.orderBy().for()` (kode kini mengurutkan id sebelum lock). | **Diperbaiki** (mock). |
| 4 | F2-REV-03 | Mock snapshot hanya mendukung `.limit()`; kode membaca daftar (`userId`,`workDate`). | **Diperbaiki** (mock; assertion cutoff tidak berubah dan lulus). |
| 5 | F2-REV-08 | Sama dengan #3. | **Diperbaiki** (mock). |
| 6 | F2-REV-01 | `clockIn` kini mewajibkan GPS (`latitude/longitude/accuracy`) dan memakai `resolveAttendanceScheduleBatch`; fixture lama tidak memenuhi. | **Belum**: perlu fixture GPS + adaptor batch + `orderBy`; tiap perbaikan membuka drift berikutnya. |
| 7 | F2-REV-04 | Sama dengan #6 (+ `orderBy` pada resolver). | **Belum**. |
| 8 | F2-REV-07 | `loadResolverData` memakai `innerJoin`/`orderBy` yang tak ada di mock. | **Belum**. |
| 9 | `phase2-clock-effective-rbac` A-05 | GPS wajib + resolver batch. | **Belum**. |

Klasifikasi: #6–#9 **harus diperbaiki sebelum production** (tes ini menjaga invarian clock atomik, cutoff 20:00 WIB, overnight, rollback audit). Kode produksi untuk jalur itu tidak berubah oleh branch ini, namun tanpa tes yang hijau invarian tersebut tidak terbukti. Hasil: baseline 9 → 4 gagal.

## 7. Verifikasi PWA (emulasi vs perangkat)

| Aspek | Metode | Hasil |
|---|---|---|
| Manifest | tinjauan kode | `display: standalone`, `start_url /dashboard`, ikon 192/512/maskable. Belum diuji: instalasi nyata. |
| Service worker | tinjauan `public/sw.js` (tidak berubah dari `main`) | Cache-first hanya untuk ikon/favicon; halaman, API, Server Action network-only → tidak ada data pribadi di cache. Tanpa halaman offline. Belum diuji: registrasi/update SW pada build produksi. |
| Offline guard | unit controller + emulasi `setOffline` | Aksi diblokir dengan toast, indikator offline, tidak ada refresh saat offline; halaman termuat tetap utuh tanpa overflow. |
| Resume | unit (dedup + cooldown 60 dtk) + event sintetis `visibilitychange`/`pageshow` | Lulus. Belum diuji: resume dari background pada perangkat nyata. |
| Pergantian tanggal WIB | unit controller (midnight) + unit agenda (tahun baru) | Lulus. |
| Safe area | tinjauan statis: `viewportFit: cover`; inset pada header, bottom nav, banner PWA desktop | Belum diuji pada notch/home-indicator nyata; konten tidak memakai inset horizontal (manifest portrait). |
| Standalone `display-mode` | tidak dapat diemulasi andal | **Belum diuji.** |

## 8. Perubahan DV-06

- Test DV-05 tanggal dinamis+tetap diganti tanggal turunan "hari ini WIB" + tes pergantian tahun dengan jam dibekukan (deterministik).
- Token `--primary-text` (campuran `--primary` dan `--foreground`, hue tetap) untuk teks aksen widget dashboard; `--primary` untuk fill tidak berubah. `primary-foreground` gelap untuk pine dan obsidian (selain emerald/amber/teal/solarized dari DV-05). Modul lain tidak diubah, kecuali tambahan `pointer-coarse` pada `Header` dan `NotificationBell`.
- Target sentuh ≥44px juga pada tablet berpointer sentuh (`pointer-coarse:`): 0 target kecil pada konten dashboard di 1024 dan 1180px (sidebar masih kecil: R-04).
- Perbaikan 5 tes basi (§6).
- Tes integrasi SQL nyata (3 berkas, 11 tes; dilewati bila `DV06_LOCAL_PG_URL` kosong): lihat prosedur guard baru pada §12. Jangan gunakan database bersama, tunneling, staging, atau production.

## 9. Hasil gate historis CP-06 (sebelum remediasi independen)

| Gate | Hasil |
|---|---|
| Vitest penuh | 873 lulus / 40 dilewati (29 lama + 11 integrasi tanpa env) / **4 gagal baseline** (§6) |
| Vitest integrasi SQL nyata | 11/11 lulus pada PostgreSQL 16 lokal |
| Fokus DV-05/06 | `dashboard-dv05-responsive` 10/10 |
| `tsc --noEmit` | 9 error baseline (`leave-workdays.test.ts`), 0 baru |
| ESLint (`src`) | 1 error + 13 warning pra-ada (identik `main`); 0 pada berkas yang diubah |
| `npm run build` | sukses |
| `git diff --check` | bersih |
| Smoke browser (Chromium, harness data sintetis) | 24 kombinasi: 0 overflow, 0 tabrakan; touch target <1024px lengkap; tablet sentuh 1024/1180 konten dashboard lengkap; reduced motion: 0 animasi; DnD keyboard+mouse berhasil; offline/resume sintetis OK |

Artefak: `screenshots/dv05/`, `screenshots/dv06/`, `dv05-harness/` (halaman uji sementara + skrip + `matrix-dv06.json`, `themes-dv06.json`).

## 10. Checklist kesiapan Staging dan UAT

- [ ] PO menyetujui preview staging pada Neon `arka-pengembangan` (PO-04); tidak ada perubahan DB/env/Vercel oleh pengembang.
- [ ] Deploy preview dari branch `refactor/dashboard-experience` (bukan `main`); tanpa migrasi (tidak ada perubahan schema).
- [ ] Verifikasi tag cache: ubah data cuti/lembur/kalender → agenda dashboard berubah dalam batas invalidasi.
- [ ] Ukur di staging: statement dan p50/p95 untuk Super Admin dan pegawai; bandingkan dengan `main`.
- [ ] UAT peran: pegawai biasa, approver cuti, bendahara, admin persuratan, Super Admin; cabut capability → data hilang pada muatan berikutnya.
- [ ] UAT perangkat fisik: iPhone Safari + PWA standalone, Android Chrome + PWA, tablet iPad landscape ≥1024px; safe area, resume dari background, offline, jam 00:00 WIB.
- [ ] UAT personalisasi: urutan/visibilitas bertahan setelah reload; drag sentuh nyata.
- [ ] UAT absensi: clock in/out WFO/WFH/dinas luar, GPS ditolak, di luar radius, shift malam — pada akun uji.
- [x] Perbaiki R-01 (4 tes absensi, unit).
- [ ] Putuskan R-03/R-04 dan cek ulang R-05/R-06 pada browser/SQL lokal.
- [ ] Review independen Codex atas butir PARTIAL; persetujuan PO untuk merge (belum ada merge ke `main`).

## 11. Belum diuji (tidak diklaim PASS)

Perangkat fisik; Safari/WebKit/Firefox; PWA standalone, instalasi, update SW pada build produksi; safe-area nyata; drag sentuh nyata; sesi Better Auth nyata end-to-end (klik UI simpan → reload) — persistensi dan transisi tab diuji pada tingkat server page + SQL nyata, bukan lewat browser terautentikasi; keakuratan angka metrik pada data volume produksi; latensi Neon; WCAG penuh dan pembaca layar; Lighthouse/Web Vitals; `EXPLAIN` pada volume produksi. Status empat tes absensi historis diperbarui di §12.

## 12. Remediasi independen setelah CP-06 (basis `7b65756`)

- R-01: empat regresi tes absensi (A-05, F2-REV-01/04/07) lulus dengan fixture GPS, adaptor resolver batch, builder query penugasan/GPS kosong, serta seleksi baris menurut parameter SQL aktual alih-alih urutan pemanggilan; assertion lama dipertahankan. Logika produksi absensi tidak diubah. Ini tes mock, bukan bukti concurrency pada PostgreSQL nyata.
- R-06: query lanjutan untuk kalender, cuti, jeda, proyek menggunakan akhir interval >= besok (atau COALESCE akhir/mulai), bukan awal >= besok; deduplikasi per ID. Cache version `agenda-cp04b-v4`. Hitungan tetap batas bawah saat truncated, tanpa menaikkan batas 22 statement. Unit regresi lulus; tes SQL multi-hari ditambahkan namun belum dijalankan di lingkungan ini.
- R-05: badge status absensi menggunakan teks foreground untuk memperbesar kontras di Solarized tanpa mengubah token palet global. Belum ada pengukuran axe/browser ulang. Temuan Midnight berasal dari avatar Header bersama; penyesuaian global/sidebar ditunda ke tugas layout terpisah.
- Integrasi SQL: guard memerlukan `DV06_ALLOW_DESTRUCTIVE_TESTS=1`, URL PostgreSQL literal 127.0.0.1, port eksplisit, nama DB disposable `arka_dv06_test` (atau suffix underscore alfanumerik kecil), tanpa query/fragment; sebelum mutasi cocokkan nama database dan alamat server. DELETE dibatasi prefix ID fixture serta ID user fixture. Pakai DB lokal kosong, bukan koneksi proxy/tunnel atau DB dengan data nyata. Setup schema hanya pada DB disposable yang telah diverifikasi. Jalankan:
  `DV06_ALLOW_DESTRUCTIVE_TESTS=1 DV06_LOCAL_PG_URL=postgresql://USER@127.0.0.1:PORT/arka_dv06_test npx vitest run src/__tests__/integration --no-file-parallelism`.
- Status pengujian dan gate terbaru: lihat TEST_REPORT. Tidak ada akses database, staging, production, perubahan environment Vercel maupun merge main pada remediasi ini.

## 13. CP-09 — Remediasi final (`4615b55`)

QA-F14 (P2) dan temuan keamanan terkait diperbaiki pada server; F15/F16/F17 diperbaiki; F09 dimitigasi. Rekomendasi: **CONDITIONAL GO, production HOLD** sampai preview `4615b55` diverifikasi di staging dengan lima akun sintetis, PO memutuskan D-1, serta review Codex dan ChatGPT selesai. Rollback: `git revert` (tanpa migrasi). Detail, bukti, AC matrix dan risiko residual: [CP09_REMEDIATION_REPORT.md](./CP09_REMEDIATION_REPORT.md).
