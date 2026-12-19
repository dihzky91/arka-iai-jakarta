# ARKA Dashboard Experience 2.0 — CP-08E Final Independent QA/UAT

- Commit diuji: `d1a3ee1a675a986ea33fc1552cd8bc50222e08bc` (deployment `dpl_DDvMfv93v9U2WwBiTMhwPFhDQmkJ`, READY; alias staging `arka-iai-jakarta-dashboard-a444f3e.vercel.app` terbukti menunjuk deployment ini, service worker `arka-pwa-v3` terlayani).
- Penguji: Claude (Independent QA). Waktu uji: 2026-12-19 ±00:45–01:30 WIB (basis tanggal fixture CP-08: 19 Des 2026).
- Metode: Playwright/Chromium (emulasi, bukan perangkat fisik; geolokasi dimock), lima akun sintetis CP-07, fixture `cp08-*` di staging, gate lokal pada PostgreSQL sekali pakai (guard aktif). Kredensial dan token tidak disimpan di repo.
- Batasan dipatuhi: tidak menyentuh production, tidak merge ke main, tidak mengubah source code, tidak ada pembayaran/notifikasi eksternal, **tidak ada mutasi data staging pada putaran ini** (tidak menekan Simpan/Hapus/Duplikat/Undang; satu-satunya "klik aksi" adalah Clock In saat offline yang diblokir klien).
- Data CP-08 sesuai `CP08_HANDOVER.md` ditemukan utuh (49 agenda, 2 pengumuman, 2 surat masuk, 2 batch honorarium, 3 project).

## 1. Ringkasan
| Area | Hasil |
|---|---|
| QA-F10 (tautan menuju halaman terlarang) | **CLOSED** — Projects kini sesuai hak; halaman "Akses Ditolak" menggantikan galat generik pada 5 halaman yang ditargetkan |
| QA-F11/F12 (kontras Clock In/badge) | **CLOSED** — 0 pelanggaran axe pada 12 tema (36/36 kombinasi, state "Belum Clock In") |
| QA-F13 (validasi WFH inline) | **CLOSED** — peringatan inline, `aria-invalid`, tanpa GPS/POST |
| PWA offline reload + reconnect | **PASS (emulasi)** |
| Agenda 45 multi-hari + H+1/H+2 | **PASS (staging + PG lokal)** |
| Isolasi agenda privat/pengumuman/persuratan/honorarium | **PASS**, dengan satu temuan P2 pada kalender (QA-F14) |
| Gate lokal | Vitest 895 pass / 42 skipped / 0 failed; PG 15/15 (termasuk probe QA); tsc 9 baseline, 0 baru |
| Temuan baru | 1 × P2, 3 × P3, 2 × info; tidak ada P0/P1 |

## 2. Gate lokal di `d1a3ee1`
- Vitest penuh: 895 pass / 42 skipped / 0 failed (109 file pass, 9 skipped).
- PG integrasi (DB lokal sekali pakai, `DV06_ALLOW_DESTRUCTIVE_TESTS` + guard, `--no-file-parallelism`): 4 file / 15 tes pass, termasuk probe QA-F01 milik QA (45 event multi-hari + MULAI-BESOK/H2).
- `tsc --noEmit`: 9 error historis `leave-workdays.test.ts`, 0 baru. ESLint dan `npm run build` tidak dijalankan QA (build Vercel READY).
- Dependensi: `package.json` dan lockfile tidak berubah sejak commit CP-07.

## 3. Re-verifikasi temuan sebelumnya
| ID | Status | Bukti |
|---|---|---|
| QA-F01 starvation agenda | **CLOSED** | Staging (staff, 19 Des): "Event Mendatang" memuat "CP08 QA mulai besok" (Besok 12:00), "CP08 QA privat staff" (Besok 14:00) dan "CP08 QA mulai H+2" (21 Des 12:00) di tengah 45 event berjalan; "Agenda Hari Ini" menampilkan "Lebih dari 42 agenda hari ini" (hitungan "N+"). Probe PG lokal pass. |
| QA-F02 / F03 kontras sidebar/Header | **CLOSED** | tetap 0 pelanggaran, 12 tema × 390/1280 |
| QA-F04 akses staging | **CLOSED** | 5 akun login |
| QA-F09 "Invalid origin" di host unik commit | **OPEN (P3, konfigurasi)** | tidak diuji ulang; UAT memakai alias |
| QA-F10 | **CLOSED** | §4 |
| QA-F11 | **CLOSED** | `themes-cp08.json`: superadmin 12 tema × (390, 1280) + approver 12 tema × 1280, semua state "Belum Clock In", 0 pelanggaran; 0 overflow |
| QA-F12 | **CLOSED** | Solarized badge "Belum Clock In" tidak lagi dilaporkan |
| QA-F13 | **CLOSED** | `staging-d1a3ee1/wfh-inline.png`; lihat §5 |
| Reload offline (QA lama) | **CLOSED (emulasi)** | §6 |
Catatan: state "Sedang Bekerja"/"Absensi Selesai" tidak diulang pada 12 tema (hanya "Belum Clock In").

## 4. Projects, hak akses, dan Akses Ditolak
**Projects sebagai `cp07-staff`** (`projects-staff.png`, `menu-*.png`, `proj-detail-*.png`):
- Daftar menampilkan tepat 2 project: *CP08 QA Project member* dan *CP08 QA Project owner*. *CP08 QA Project privat admin* **tidak** muncul (superadmin melihat ketiganya). Tidak ada tombol "Project Baru".
- **Member**: menu aksi baris hanya "Buka Detail"; menu detail "Aksi lainnya" hanya "Export PDF"; tidak ada tombol Tambah Task/Milestone/Muat Template.
- **Owner**: menu baris "Buka Detail / Edit Project / Hapus"; detail memuat Edit, Export, Duplikat, Jadikan Template, Hapus Project, Tambah Task/Milestone, Muat Template.
- **Privat (bukan anggota)**, akses langsung ke `/projects/08000000-…0003`: server melempar `Error: Forbidden` (runtime log), UI menampilkan galat generik, tidak ada data project bocor (QA-F17).
- "Undang Massal" untuk staff hanya menawarkan project tujuan yang ia miliki (1: *Project owner*).
- Approver membuka `/projects` → **Akses Ditolak**.

**Akses Ditolak** (`rbac-cp08.json`; halaman: tulisan "Akses Ditolak … Kembali ke Dashboard"):
| Halaman | staff | approver | finance | correspondence |
|---|---|---|---|---|
| /surat-masuk | Ditolak | Ditolak | Ditolak | OK |
| /pegawai | Ditolak | Ditolak | Ditolak | Ditolak |
| /jadwal-ujian | Ditolak | Ditolak | Ditolak | Ditolak |
| /keuangan | Ditolak | Ditolak | OK | Ditolak |
| /projects | OK (hak) | Ditolak | Ditolak | Ditolak |
| /audit-log | Ditolak | Ditolak | Ditolak | Ditolak |
| /cuti | OK | OK | Ditolak | Ditolak |
Superadmin membuka semua halaman uji. Halaman di luar lima target masih memunculkan galat generik (QA-F17).

## 5. Absensi dan validasi WFH
- Approver: mode WFH dan Dinas Luar dengan catatan kosong, spasi saja, atau `ab` → alert inline "Catatan minimal 3 karakter untuk mode …", `aria-invalid=true`, `aria-describedby` terisi, **0 request POST**, status GPS tetap "Lokasi belum diperiksa". Dengan 3 karakter alert hilang dan `aria-invalid` terlepas (tidak disubmit).
- Offline: Cek GPS lalu Clock In saat offline → pesan "Anda sedang offline. Absensi memerlukan koneksi internet."; status tetap "Belum Clock In"; setelah online kembali 8 detik dan reload tetap "Belum Clock In" (tidak ada antrean mutasi).
- Clock in/out nyata, rollover WIB, dan GPS fisik: hasil CP-07 (emulasi) tidak diulang; GPS/izin lokasi fisik: NOT TESTED.

## 6. PWA offline dan reconnect (emulasi Chromium)
- Service worker aktif/mengendalikan halaman; cache hanya `arka-pwa-v3` berisi 4 aset ikon/favicon (tanpa HTML, API, RSC).
- Offline: reload `/dashboard` dan navigasi `/projects` → 503 dengan halaman generik "Anda sedang offline … Absensi dan perubahan data memerlukan koneksi" + tautan "Coba lagi"; tidak ada data/nama pengguna di halaman (`offline-fallback.png`).
- Reconnect: "Coba lagi" setelah koneksi pulih membuka `/dashboard` dengan sesi utuh; cache tidak berubah. Instalasi di perangkat fisik/iOS/Android: **NOT TESTED**.

## 7. Agenda, isolasi, dan angka
- **Agenda privat**: staff melihat "CP08 QA privat staff" dan tidak pernah "…privat approver"; approver sebaliknya; berlaku di dashboard, `/kalender` (tampilan Agenda) dan "Jadwal Saya". Approver tidak punya widget agenda di dashboard.
- **Pengumuman**: per-akun staff 1 belum dibaca (A dibaca), approver/finance/correspondence/superadmin 2 — sesuai fixture; dashboard staff: "1 pengumuman belum dibaca" dan kartu "Pengumuman Baru 1".
- **Persuratan**: `/surat-masuk` hanya superadmin dan correspondence (2 surat, 4 kemunculan CP08), finance/staff/approver Akses Ditolak; "2 surat masuk baru" muncul di dashboard superadmin dan correspondence saja.
- **Honorarium**: `/keuangan/honorarium` hanya finance dan superadmin; finance "1 batch honorarium menunggu keuangan" (batch draft tidak dihitung, batch terkirim dihitung), "Outstanding Rp 0 · 1 batch aktif" konsisten; correspondence/staff ditolak (galat generik, QA-F17). Tidak ada pembayaran dilakukan. **Akurasi nominal bukan-nol: NOT TESTED** (tidak ada item/nominal di fixture).
- **Cuti**: "1 cuti menunggu persetujuan" untuk approver dan superadmin.

## 8. Responsif, tema, performa
- Staff pada 8 viewport (320–1440) × 4 halaman (`/dashboard`, `/projects`, `/pengumuman`, `/surat-masuk`): 0 overflow. axe (contrast/label/button-name/link-name) pada dashboard dan `/surat-masuk`: 0 pelanggaran; temuan di halaman lain: QA-F15, QA-F16.
- TTFB `/dashboard` (warm): staff 0,63–0,67 s, superadmin 0,62–0,73 s, finance 0,58–0,64 s; ukuran dokumen transfer 155/162/105 KB (CP-07 ±18 KB dengan DB hampir kosong, naik karena payload agenda berisi data volume tinggi). Runtime log Vercel (50 menit): 15 error semuanya `Error: Forbidden` yang diharapkan (probe RBAC), 3 warning; tanpa 5xx lain.
- Konsumsi Neon: endpoint consumption 403 pada plan saat ini dan log Vercel Hobby hanya 1 jam → **tidak terukur**; tidak ada uji beban, hanya pemuatan halaman biasa oleh penguji.

## 9. Temuan baru
| ID | Sev | Temuan | Bukti |
|---|---|---|---|
| QA-F14 | **P2** | **Kalender menampilkan project privat milik orang lain.** `cp07-staff` (bukan anggota *CP08 QA Project privat admin*) melihat "Project: CP08 QA Project privat admin" pada tanggal 19 Des di `/kalender` (bulan dan Agenda), juga approver. `/projects` dan dashboard menyembunyikannya. Query kalender (`src/server/actions/calendar.ts`, kode project di sekitar baris 1123–1141) mengambil semua project non-template tanpa filter keanggotaan; berkas ini tidak diubah di CP-08. Tidak ada tautan ke detail (tidak ada pembukaan data), tetapi judul/tanggal bocor. Perlu keputusan PO: by design atau harus difilter. | `kalender-staff.png`, `kalender-agenda-staff.png`; hitung filter "Project 3" |
| QA-F15 | P3 | `/projects`: 3 `combobox` filter tanpa nama aksesibel (axe `button-name`) di semua viewport | axe staff |
| QA-F16 | P3 | `/pengumuman`: badge "Baru/Terbaca" biru `#2563eb` di `#e5ecf…` 4,36:1 (<4,5:1), 2 elemen | axe staff |
| QA-F17 | P3 | Galat generik masih muncul (Forbidden benar, UX bukan "Akses Ditolak") pada `/surat-keluar`, `/keuangan/honorarium`, `/sertifikat/kegiatan` untuk peran tak berizin dan detail project privat langsung — di luar 5 halaman target CP-08A | `rbac-cp08.json`, runtime log |
| QA-I1 | info | Owner staff melihat "Duplikat Project" dan "Jadikan Template" di detail padahal gating daftar menyatakan create terbatas; hasil sisi server **tidak diuji** (tidak ada mutasi) | `proj-detail-2.png` |
| QA-I2 | info | Dua `POST /absensi → Forbidden` terekam di runtime log saat sweep halaman oleh peran tanpa hak (kemungkinan server action latar di `/absensi`); tidak ada dampak data | runtime log 17:53 UTC |
| QA-I3 | info | "Undang Massal" (staff owner) menampilkan daftar 8 pegawai dengan email; tampaknya perilaku lama | `undang-massal-staff.png` |

## 10. Matriks AC-01..AC-18 (bukti aktual)
| AC | Status | Dasar |
|---|---|---|
| AC-01 layout per peran | **PASS (emulasi)** | 5 akun; staff 8 viewport × 4 halaman, 0 overflow |
| AC-02 personalisasi tersimpan | **PASS (bukti CP-07)** | urut/sembunyikan/simpan/reset/reload di `19d96c3`; **tidak diulang di `d1a3ee1`** (tidak ada mutasi pada putaran ini) |
| AC-03 widget sesuai kapabilitas | **PASS** | F10 tertutup; staff Projects sesuai keanggotaan; approver Projects ditolak |
| AC-04 kartu absensi | **PASS (emulasi)** | WFH/Dinas Luar inline, offline diblokir; clock in/out dari CP-07; GPS fisik NOT TESTED |
| AC-05 integritas absensi | **PARTIAL** | tanpa antrean offline; rollover WIB (CP-07); konkurensi/shift lain NOT TESTED |
| AC-06 angka belum dibaca/perlu perhatian | **PASS (fixture)** | pengumuman per akun, surat, batch, cuti; notifikasi bel tidak diuji |
| AC-07 akurasi kepegawaian | **PARTIAL** | metrik terender; kebenaran nominal/jumlah vs data riil NOT TESTED |
| AC-08 capability per akun | **PASS** | tab, route, Akses Ditolak, Aksi Cepat |
| AC-09 isolasi data | **FAIL (QA-F14, P2) / perlu keputusan PO** | agenda privat, pengumuman, persuratan, honorarium, project privat di `/projects` terisolasi; kalender membocorkan judul/tanggal project privat |
| AC-10 tanpa polling DB baru | **PASS (kode+unit)** | traffic staging NOT TESTED |
| AC-11 performa/beban | **PARTIAL** | TTFB/ukuran ringan; konsumsi Neon/Vercel tak terukur; nominal bukan-nol dan beban realistis NOT TESTED |
| AC-12 responsif | **PASS (emulasi)** | perangkat fisik NOT TESTED |
| AC-13 12 tema/kontras | **PASS (dashboard)** | 0 pelanggaran pada 36 kombinasi; F15/F16 di luar dashboard |
| AC-14 PWA | **PASS (emulasi)** | offline reload, reconnect, tanpa cache data; instalasi fisik NOT TESTED |
| AC-15 kompatibilitas preferensi lama | **PASS (lokal)** | unit + PG lokal |
| AC-16 kualitas build/test | **PASS (tes), build tidak diulang QA** | §2; Vercel READY |
| AC-17 tanpa dependensi baru | **PASS** | `package.json`/lockfile tidak berubah |
| AC-18 persetujuan PO | **PENDING** | menunggu PO |

## 11. Rekomendasi kesiapan production
**CONDITIONAL GO** untuk production, dengan syarat sebelum rilis:
1. **PO memutuskan QA-F14** (kalender memperlihatkan judul/tanggal project privat): jika bukan by design, filter kalender berdasarkan keanggotaan dan uji ulang; jika by design, catat dan ubah AC-09.
2. **Persetujuan PO atas AC-18**, dan merge ke `main` melalui proses yang disetujui (tidak dilakukan QA).
3. **Uji perangkat fisik** (Android/iOS: instal PWA, GPS nyata, offline) dan smoke test absensi pada satu akun nyata di production dengan rencana rollback.
4. **Pemantauan konsumsi Neon/Vercel** lewat konsol (tidak terukur dari sini), serta verifikasi angka dengan nominal honorarium bukan-nol dan data riil (AC-07/AC-11) di pelepasan awal.
5. Tindak lanjut non-blokir: QA-F15, F16, F17, QA-I1 (konfirmasi gating Duplikat/Template di sisi server), QA-F09.

Tidak ditemukan P0/P1; seluruh temuan P2/P3 sebelumnya (F01–F04, F10–F13, reload offline) tertutup berdasarkan bukti di atas. Rekomendasi ini bukan persetujuan rilis: keputusan akhir ada pada Product Owner setelah final review ChatGPT.

Bukti: `docs/dashboard-experience/qa-uat/staging-d1a3ee1/` (rbac, tema, viewport JSON dan tangkapan layar).
