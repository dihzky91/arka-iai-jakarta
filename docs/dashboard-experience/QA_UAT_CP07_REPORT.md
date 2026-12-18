# ARKA Dashboard Experience 2.0 — CP-07 Independent Staging QA/UAT

- Commit diuji: `19d96c38edeaeb53b4277b26c70b464f3b6d0160` (deployment `dpl_3BLNiDnYpV52dSG2Fu9dRNNqzkH7`, branch `refactor/dashboard-experience`).
- Staging: alias `arka-iai-jakarta-dashboard-a444f3e.vercel.app` (menunjuk ke deployment di atas); Vercel Authentication ditembus dengan share link yang disetujui PO. Kredensial dan token **tidak** disimpan di repo.
- Penguji: Claude (Independent QA). Waktu uji: 2026-12-18 ±23:00 s.d. 2026-12-19 00:03 WIB.
- Metode: Playwright/Chromium (emulasi — **bukan perangkat fisik**; geolokasi dimock), lima akun sintetis `cp07-*@example.test`, ditambah gate lokal pada PostgreSQL sekali pakai. Tidak menyentuh production, tidak mengubah source code, tidak merge ke main.
- Mutasi di staging hanya: preferensi dashboard `cp07-staff` (diatur lalu direset ke bawaan), satu clock-in + clock-out `cp07-staff` (2026-12-18). Percobaan WFH `cp07-approver` ditolak validasi (tidak ada data tersimpan).
- Catatan data: DB staging praktis kosong (±9 users, 6 baris absensi, 0 surat masuk, 0 honorarium). Uji angka dan isolasi **berbasis data** karenanya tidak dapat dilakukan dan ditandai sesuai.

## 1. Ringkasan
| Area | Hasil |
|---|---|
| Login 5 akun | **PASS** — semua masuk ke `/dashboard` dengan nama/peran sesuai |
| RBAC tab dashboard | **PASS** — tab terlihat dan `?tab=` sesuai peran; tab tak berizin jatuh ke Ringkasan |
| RBAC route/server | **PASS dengan catatan** — server melempar `Error: Forbidden` (terbukti di runtime log), tidak ada data bocor; UX = halaman galat generik (QA-F10) |
| Personalisasi widget | **PASS (staging)** — urut keyboard, sembunyikan, simpan, reload, reset; terisolasi per akun |
| Absensi (GPS mock, clock in/out, WFH, rollover WIB) | **PASS (emulasi)** |
| Responsif 8 viewport | **PASS (emulasi)** — staff 0 overflow di 320–1440 |
| 12 tema | **FAIL minor** — 1 pelanggaran kontras di semua tema + 1 tambahan Solarized (QA-F11/F12) |
| Regresi agenda volume tinggi | **PASS lokal (PG)**; **NOT TESTED di staging** (tidak ada fixture; Neon MCP read-only) |
| PWA | **PARTIAL** — manifest dan service worker aktif; reload offline masih gagal |
| Neon/Vercel resource | **PARTIAL** — hanya TTFB/ukuran; metrik konsumsi tidak tersedia |

## 2. Gate lokal di `19d96c3`
- Vitest penuh: 886 pass / 42 skipped / 0 failed.
- PG integrasi (DB lokal sekali pakai, guard aktif): 13/13 pass; probe QA-F01 milik QA 2/2 pass (gagal di `a444f3e`).
- `tsc`: 9 error historis `leave-workdays.test.ts`, 0 baru. ESLint dan `npm run build` tidak dijalankan QA.

## 3. Re-verifikasi temuan QA sebelumnya
| ID | Status | Bukti |
|---|---|---|
| QA-F01 agenda starvation | **CLOSED (lokal PG)**; staging NOT TESTED | probe QA pass; staging tanpa fixture volume tinggi |
| QA-F02 kontras sidebar (Solarized/Midnight, 1280px) | **CLOSED (staging)** | axe color-contrast dashboard superadmin staging, 12 tema × 390/1280: tidak ada pelanggaran dari sidebar/Header (`staging-19d96c3/stg-themes-vp.json`) |
| QA-F03 Midnight 390px (avatar Header) | **CLOSED (staging)** | pelanggaran satu-satunya di Midnight 390px adalah tombol Clock In (QA-F11), bukan avatar |
| QA-F04 akses/akun staging | **CLOSED** | SSO tertembus via share link; 5 akun login |
| QA-F05..F08 (P3/info lama) | tidak diuji ulang satu per satu; reload offline **masih terbuka** | §5 PWA |
| QA-F09 login "Invalid origin" di host unik commit | **OPEN (konfigurasi, P3)** | login hanya jalan di alias `…a444f3e…`; host unik commit menolak |

## 4. Temuan baru
| ID | Sev | Temuan | Bukti |
|---|---|---|---|
| QA-F10 | **P2** | `cp07-staff` melihat tautan ke halaman yang ditolak server: sidebar "Projects", Aksi Cepat **"Buka Projects"**, dan widget Projects Overview/Semua Task; `/projects` → `Error: Forbidden` → halaman "Terjadi Kesalahan" generik (juga `/surat-masuk`, `/pegawai`, `/jadwal-ujian`, `/keuangan` untuk peran tak berizin). Penyebab mungkin kapabilitas akun sintetis (tidak punya `projects:view`) atau gating tautan/widget tidak selaras dengan guard halaman — butuh keputusan ChatGPT/PO. Isolasi data aman; masalahnya konsistensi dan UX. | runtime log Vercel `GET /projects … Error: Forbidden`; `rbac.json`; Aksi Cepat per peran |
| QA-F11 | **P3** | Tombol "Clock In" (putih di `#009966`) kontras **3,65:1** (<4,5:1) di **semua 12 tema**, state "Belum Clock In" | axe pada superadmin staging, 24/24 kombinasi |
| QA-F12 | **P3** | Solarized: badge "Belum Clock In" `#586e74` di `#f0e8d1` 4,4:1 | axe 390 dan 1280 |
| QA-F13 | P3/info | WFH tanpa catatan hanya memunculkan toast "Catatan wajib diisi untuk mode WFH."; tidak ada galat inline | uji approver |
| Catatan QA | info | Harness lokal sebelumnya memakai state `clock=in` sehingga F11/F12 (state "Belum Clock In") lolos; ini celah cakupan penguji, bukan regresi `19d96c3`. | — |

Header respons `/login`: HSTS dan `no-store` ada; `X-Frame-Options`, `X-Content-Type-Options`, CSP, `Referrer-Policy` tidak terlihat (P3, belum dikonfirmasi apakah diatur di tempat lain).

## 5. Detail bukti
- **Login dan tab** (`rbac.json`): superadmin 7 tab; staff dan approver Ringkasan+Kepegawaian; finance Ringkasan+Keuangan; correspondence Ringkasan+Persuratan. `?tab=` ke tab tak berizin → Ringkasan.
- **Aksi Cepat**: superadmin 10 aksi; staff (Absensi & Rekap, Ajukan Cuti, Buka Projects); approver (Absensi & Rekap, Persetujuan Cuti); finance (Proses Honorarium); correspondence (Catat Surat Masuk, Buat Surat Keluar, Buka Disposisi). Semua tautan berizin terbuka (200); tautan Projects milik staff → Forbidden (QA-F10).
- **Isolasi/RBAC**: `/audit-log` ditolak untuk 4 non-superadmin; `/keuangan` hanya finance+superadmin; `/surat-masuk` hanya correspondence+superadmin. Preferensi staff tidak memengaruhi approver (approver 4 widget, staff 9). Approver melihat "Hadir hari ini 1" (clock-in staff) sesuai cakupannya. **Isolasi data privat antar user: NOT TESTED** (tidak ada fixture privat).
- **Personalisasi** (staff): tukar urutan via keyboard → simpan → reload: tetap; sembunyikan "Statistik Cepat" → hilang setelah reload, saklar tetap mati; "Reset" langsung menyimpan dan menutup dialog, bawaan pulih setelah reload. DnD mouse hanya diuji lokal.
- **Absensi** (geolokasi dimock, zona Asia/Jakarta): Cek GPS → "Dalam jangkauan, 0 m dari kantor, radius 150 m"; Clock In berhasil (terlambat 876 mnt karena uji malam hari), kartu → "Sedang Bekerja", persisten setelah reload dan di `/absensi`; Clock Out → "Absensi Selesai", persisten. **Rollover WIB**: halaman dibiarkan terbuka tanpa reload; pukul 00:01:30 WIB (19 Des) kartu otomatis kembali "Belum Clock In" dan jam kerja berubah ke 09:00–17:00 (jadwal Sabtu), tetap benar setelah reload. GPS/izin lokasi fisik, offline saat clock-in, konkurensi: NOT TESTED.
- **Responsif dan tema**: staff (tema Ocean) 320/360/390/414/768/1024/1280/1440: 0 overflow, 0 pelanggaran kontras; elemen <44px hanya di ≥1024px (15, antarmuka pointer). Superadmin 12 tema × 390/1280: 0 overflow; kontras lihat F11/F12. Tema × viewport penuh (96 kombinasi) tidak dijalankan.
- **PWA**: `/manifest.webmanifest` 200 (standalone, start `/dashboard`, ikon 192/512/maskable, tanpa shortcuts); `/sw.js` aktif di scope `/`; reload offline gagal `ERR_INTERNET_DISCONNECTED`; install prompt/terpasang di perangkat: NOT TESTED.
- **Performa ringan**: TTFB `/dashboard` staff 1,7 s (cold) → 0,6–0,7 s (warm), dokumen ±18 KB; 7 tab superadmin TTFB 0,58–0,87 s. `get_project_consumption` Neon 403 (butuh plan Launch+); runtime log Vercel Hobby hanya 1 jam: konsumsi Neon/Vercel **tidak dapat diukur**. Beban yang diberikan kecil (±300 request).

Bukti: `docs/dashboard-experience/qa-uat/staging-19d96c3/` (JSON dan tangkapan layar), `qa-uat/themes-axe-19d96c3.json`, `qa-uat/viewport-matrix-19d96c3.json`.

## 6. Matriks AC-01..AC-18 (berbasis bukti nyata)
| AC | Status | Dasar |
|---|---|---|
| AC-01 layout per peran | **PASS (emulasi)** | 5 akun di 1280; staff 8 viewport tanpa overflow |
| AC-02 personalisasi tersimpan | **PASS (staging)** | urut, sembunyikan, simpan, reset, reload; terisolasi per akun |
| AC-03 widget sesuai kapabilitas | **PARTIAL** | widget berbeda per peran, tetapi staff melihat widget/tautan Projects yang ditolak server (QA-F10) |
| AC-04 kartu absensi | **PASS (emulasi GPS)** | Cek GPS, Clock In/Out, validasi WFH |
| AC-05 integritas absensi | **PARTIAL** | persisten dan rollover WIB PASS; konkurensi/offline/shift lain NOT TESTED |
| AC-06 notifikasi/unread | **NOT TESTED** | data kosong |
| AC-07 akurasi kepegawaian | **NOT TESTED (angka)** | tab render untuk peran berizin; data kosong |
| AC-08 capability per akun | **PASS (dashboard) dengan temuan** | tab dan route; UX Forbidden = F10 |
| AC-09 isolasi data | **PARTIAL** | otorisasi terbukti; isolasi data privat NOT TESTED |
| AC-10 tanpa polling DB baru | **PASS (kode+unit)** | traffic staging NOT TESTED |
| AC-11 performa/beban | **PARTIAL** | TTFB/ukuran saja; konsumsi Neon/Vercel tak terukur; data realistis NOT TESTED |
| AC-12 responsif | **PASS (emulasi)** | perangkat fisik NOT TESTED |
| AC-13 12 tema/kontras | **FAIL minor** | F11 (semua tema), F12 (Solarized); F02/F03 tertutup |
| AC-14 PWA | **PARTIAL** | manifest/SW OK; reload offline gagal; install NOT TESTED |
| AC-15 kompatibilitas preferensi lama | **PASS (lokal)** | unit + SQL lokal |
| AC-16 kualitas build/test | **PASS (tes)**; build tidak diulang QA | §2; deployment Vercel READY |
| AC-17 tanpa dependensi baru | **PASS** | tinjauan sebelumnya, tidak diulang |
| AC-18 persetujuan PO | **PENDING** | menunggu PO |

## 7. Rekomendasi
**NO-GO untuk production (tetap HOLD).** **CONDITIONAL GO untuk lanjut ke UAT bisnis di staging**, dengan syarat:
1. QA-F10 diputuskan: selaraskan gating sidebar/Aksi Cepat/widget dengan guard halaman (atau koreksi kapabilitas akun staff), dan idealnya tampilkan halaman penolakan yang jelas, bukan galat generik.
2. QA-F11/F12 diperbaiki (kontras Clock In dan badge Solarized).
3. Keputusan atas reload offline (AC-14).
4. Staging diberi fixture sintetis bervolume dan privat (agenda di atas batas 40 per sumber, surat, honorarium, event privat lintas akun) agar AC-06/07/09/11 dan regresi agenda di staging dapat diuji; konsumsi Neon/Vercel dipantau lewat konsol.

Tidak ada temuan P0/P1. Menunggu final review ChatGPT.
