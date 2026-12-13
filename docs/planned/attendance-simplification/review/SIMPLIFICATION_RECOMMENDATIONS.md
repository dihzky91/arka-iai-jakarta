> **Rekam review historis.** Keputusan dan alokasi yang berlaku ada di [Decision Log](../DECISION_LOG.md), [matriks resolusi](../REVIEW_RESOLUTION_MATRIX.md) dan [Implementation Tasks](../IMPLEMENTATION_TASKS.md).

# Simplification Recommendations

Arsitektur target hasil revisi atas [PROPOSED_ARCHITECTURE](../PROPOSED_ARCHITECTURE.md). Prinsip: *Simple by Default, Smart When Needed*. Setiap rekomendasi merujuk temuan di [ARCHITECTURE_FINDINGS](ARCHITECTURE_FINDINGS.md). Nama tabel/kolom adalah usulan desain. Codex menetapkan DDL final.

## 0. Ringkasan: apa yang dihapus, disederhanakan, dipertahankan

| Komponen | Aksi | Catatan |
| --- | --- | --- |
| Roster draft/publish (UI + aksi + penanda dirty) | Hapus setelah mapping | Diganti Schedule Override. Tabel `attendance_roster_days` read-only untuk histori. |
| State draft versi grup di UI | Hapus dari UI | Versi tetap dibuat di server, langsung published. |
| Reminder projection (`attendance_reminder_jobs`), dirty dates, reconciliation, horizon, lease/reclaim | Hapus setelah cutover | Tabel 0088 dibekukan, drop fisik ditunda. |
| 13 call site `markAttendanceReminderScopeDirty` | Hapus | Evaluator membaca jadwal live. |
| Pembuatan snapshot oleh evaluator reminder | Hapus | AF-02. |
| Resolver tunggal duplikat | Gabung ke batch | AF-15. |
| `AbsensiConfigDialog` + aksi lokasi/config legacy | Pensiunkan | AF-07, AF-11. |
| Nominatim klien | Ganti | Proxy server Geoapify untuk admin. |
| Versi shift/grup, membership efektif, snapshot fakta masuk | Pertahankan | Dibutuhkan histori dan rekap. |
| Global Notification Engine, Push Queue, guard pra-kirim, SW | Pertahankan | Tambah kirim inline. |
| Koreksi: request, events, overlay, reassign | Pertahankan + perbaiki | AF-09, AF-10. |
| Overnight shift (`end_day_offset`) | Pertahankan kompatibilitas | Tidak ada UI baru. Lihat §1.5. |

## 1. Model jadwal

### 1.1 Entitas yang dilihat admin

| Entitas | Yang dilihat admin | Yang terjadi di server |
| --- | --- | --- |
| **Shift Pool** | Nama, jam masuk, jam pulang, status aktif | Edit membuat `attendance_shift_versions` baru (immutable). Admin tidak melihat nomor versi, hanya "Riwayat perubahan". |
| **Attendance Group** | Nama, hari kerja → shift, lokasi yang diizinkan, mode yang diizinkan, approver koreksi, anggota | Simpan = versi grup published baru dengan `effective_from` dari pilihan "Mulai berlaku". Tidak ada tombol Terbitkan. |
| **Membership** | Satu grup aktif per pegawai, dengan tanggal mulai | Pindah grup = tutup membership lama di `D−1` dan buka baru di `D` dalam satu transaksi. |
| **Schedule Override** | Per pegawai per tanggal: Masuk (dengan shift), Libur, atau Hari pengganti (pasangan) | Satu baris unik `(user_id, work_date)`. |
| **Libur bersama/nasional** | Tetap di modul Kalender existing | Dibaca resolver. Tidak diubah. |

Pilihan "Mulai berlaku" pada setiap perubahan: **Sekarang**, **Besok**, **Tanggal tertentu** (PO-03).

### 1.2 Usulan tabel override

```sql
-- Usulan, DDL final oleh Codex
CREATE TABLE attendance_schedule_overrides (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('work','off')),
  shift_version_id text REFERENCES attendance_shift_versions(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  pair_id text,                    -- hari pengganti: dua baris off/work berbagi pair_id
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','roster_migration')),
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by text REFERENCES users(id),
  updated_at timestamptz,
  UNIQUE (user_id, work_date),
  CHECK ((kind = 'work') = (shift_version_id IS NOT NULL))
);
```

Override dihapus dengan soft-delete atau audit log. Riwayat perubahan dicatat di `audit_logs` existing.

### 1.3 Urutan resolusi (satu resolver batch)

```
1. membership efektif pada work_date            → tidak ada: "tidak terjadwal"
2. versi grup published efektif (≤ work_date)
3. fixed weekday → shift_version | off
4. libur nasional / cuti bersama (Kalender)     → off, kecuali grup punya working_override
5. libur grup                                    → off / working_override
6. Schedule Override individu                    → menang atas 1–5
```

Cuti approved tidak mengubah jadwal. Cuti dibaca sebagai **eksklusi** oleh reminder dan rekap (PO-02: cuti tidak dibatalkan otomatis oleh perubahan jadwal).

### 1.4 Snapshot dua bagian (AF-02)

| Bagian | Dibuat | Isi | Mutable? |
| --- | --- | --- | --- |
| Fakta masuk | Clock-in (atau keputusan koreksi untuk tanggal tanpa snapshot) | versi grup, versi shift, `starts_at`, keterlambatan, kebijakan lokasi | Tidak |
| Ekspektasi pulang | Dibaca live dari resolver selama sesi terbuka | `ends_at` efektif saat ini | Ya, sampai clock-out |
| Pulang final | Clock-out | `final_ends_at`, `ended_by_schedule_version` | Tidak |

Perubahan ekspektasi pulang saat sesi terbuka dicatat ke `audit_logs` (nilai lama, nilai baru, aktor). Snapshot existing yang dibuat evaluator reminder **tanpa** absensi pada tanggal itu dapat diabaikan atau dihapus oleh migrasi data. Codex memutuskan setelah inventaris Development.

Window clock-out: `max(ends_at efektif, clock-in) + 8 jam` (mempertahankan D-05 lama). Jika jam pulang baru sudah lewat, clock-out tetap diterima (PO-03).

### 1.5 Overnight shift

Pertahankan `end_day_offset` dan logika work date = tanggal mulai shift. Form Shift Pool **tidak** menampilkan toggle lintas hari untuk shift baru kecuali shift existing sudah memakainya (tampilkan read-only). Evaluator reminder membaca hari ini dan kemarin untuk menutup kasus ini. Jalankan inventaris shift `end_day_offset = 1` di production sebelum memutuskan penghapusan.

### 1.6 Migrasi roster → override

1. Inventaris read-only: jumlah grup bertipe roster, baris roster published/draft per tanggal di Development dan production.
2. Untuk tanggal ≥ hari ini: baris published → override `work`/`off` dengan `source = 'roster_migration'`. Draft diabaikan (tidak pernah memengaruhi jadwal).
3. Grup roster → grup fixed dengan semua hari "off", sehingga override menjadi satu-satunya sumber hari kerja. Ini menjaga perilaku "roster kosong ≠ hari kerja diam-diam". Pada model baru, roster kosong berarti **off** (bukan `unresolved_roster`), sehingga clock tetap dapat dilakukan sebagai "di luar jadwal" (PO-01).
4. Golden parity: resolver lama vs baru per pegawai/tanggal pada rentang yang dimigrasi.

Jika inventaris menunjukkan nol grup roster di production, langkah 2–3 cukup dijalankan di Development.

## 2. Default jadwal (AF-14)

| Shift | Jam | Grup default | Hari |
| --- | --- | --- | --- |
| Weekday | 09.00–16.00 WIB | Grup Weekday | Senin–Jumat |
| Weekend | 08.00–17.00 WIB | Grup Weekend | Sabtu–Minggu |

Seed idempotent. Tanpa auto-enroll pegawai (D-05 lama tetap berlaku). Lokasi default diambil dari pool aktif yang dikonfirmasi admin.

## 3. Clock per sisi dan lokasi

### 3.1 Tabel sisi (AF-04)

```sql
-- Usulan
CREATE TABLE attendance_clock_sides (
  absensi_id text NOT NULL REFERENCES absensi_karyawan(id) ON DELETE CASCADE,
  side text NOT NULL CHECK (side IN ('in','out')),
  at timestamptz NOT NULL,
  mode text NOT NULL CHECK (mode IN ('wfo','wfh','dinas_luar')),
  note text,
  lat numeric(9,6), lng numeric(9,6), accuracy_m integer,
  position_at timestamptz,
  location_status text NOT NULL CHECK (location_status IN
    ('verified','outside_radius','unavailable','denied','not_required')),
  matched_location_id text REFERENCES absensi_locations(id) ON DELETE SET NULL,
  distance_m integer, radius_m integer,
  outside_schedule boolean NOT NULL DEFAULT false,
  penugasan_id text REFERENCES pengajuan_penugasan(id) ON DELETE SET NULL,
  PRIMARY KEY (absensi_id, side)
);
```

Dual-write ke kolom legacy (`mode_kerja` dari sisi masuk, `lat/lng_*`, `jarak_*`) sampai cleanup.

### 3.2 Aturan validasi server

| Mode | GPS | Hasil |
| --- | --- | --- |
| WFO | Valid, akurasi ≤ batas (OD-01), umur ≤ 2 menit, dalam radius lokasi grup mana pun | Diterima, `verified`, lokasi dengan jarak minimum (tie-break ID). |
| WFO | Di luar radius | **Ditolak**. Pesan menyarankan WFH/Dinas Luar. |
| WFO | Gagal/ditolak/akurasi buruk | **Ditolak**. Pesan menjelaskan cara mengaktifkan lokasi. |
| WFH / Dinas Luar | Valid | Diterima, keterangan wajib, status `verified`/`outside_radius` hanya sebagai informasi. |
| WFH / Dinas Luar | Gagal atau ditolak | Diterima, keterangan wajib, `unavailable`/`denied` (PO-04). |

`unavailable`/`denied` **tidak pernah** diartikan "di luar kantor" di rekap. Label: "Lokasi tidak terverifikasi".

Mode yang diizinkan per grup tetap ada. Mode masuk dan pulang dipilih terpisah (BR-04).

### 3.3 Off-day (AF-03)

Tanpa jadwal → `outside_schedule = true`, tanpa keterlambatan, tanpa reminder. Validasi lokasi tetap sama dengan tabel di atas.

### 3.4 Location Pool (AF-11)

- Satu editor di Kelola Absensi. Field: nama, alamat (teks), lat/lng, radius (25–1.000 m, default 100), status.
- Pencarian: route server `/api/geocode/search` (hanya `absensi:manage`) → Geoapify Autocomplete. Key di env server. Debounce klien 400 ms, minimal 3 karakter, batas 30 request/menit/user, timeout 3 detik, `AbortController` untuk respons basi.
- Fallback selalu tersedia: tempel koordinat/URL Google Maps (parser existing), "Gunakan lokasi saya", drag pin, input lat/lng manual.
- Soft archive. Resolver mengabaikan lokasi terarsip saat validasi clock.
- Versi grup tetap menyimpan relasi lokasi (histori). Perubahan koordinat/radius lokasi berlaku segera dan diaudit.

### 3.5 Geocoding dan privasi (PO-08)

| Kebutuhan | Rekomendasi | Status |
| --- | --- | --- |
| Autocomplete alamat admin | Geoapify via proxy server | Setelah verifikasi terms (G-07) |
| Reverse geocoding koordinat pegawai | **Ditunda**. Tampilkan nama lokasi kantor yang cocok atau "Di luar lokasi terdaftar" | Menunggu OD-05 |
| Tile peta | OSM `tile.openstreetmap.org` hanya di editor lokasi admin, atribusi lengkap | Volume kecil, sesuai kebijakan tile |
| Data yang dikirim ke provider | Hanya teks pencarian admin. Tidak ada identitas atau koordinat pegawai. | — |

Kuota Geoapify Free yang dipublikasikan: 3.000 kredit/hari. Pencarian admin untuk 13 pegawai jauh di bawah batas ini. Penyimpanan hasil, atribusi dan penggunaan organisasi **harus diverifikasi** pada terms resmi sebelum aktivasi.

### 3.6 Penugasan (BR-05)

- Pada clock dengan mode Dinas Luar, tampilkan saran Penugasan milik pegawai sendiri dengan `tanggal = work_date`. Urutkan berdasarkan kedekatan `jam_mulai`/`jam_selesai` (teks `HH:mm` WIB) ke waktu clock. Tampilkan status penugasan sebagai label.
- Pilihan opsional. "Tanpa referensi" selalu tersedia.
- Simpan `penugasan_id` nullable di sisi clock. Validasi server: milik pegawai, tanggal cocok. Status tidak divalidasi.
- Penugasan dibatalkan/ditolak/dihapus: clock tetap. FK `ON DELETE SET NULL`.
- Tidak ada approval baru, tidak ada salinan data Penugasan.

## 4. Reminder evaluator on-demand

### 4.1 Alur per tick

```
POST /api/cron/attendance-tick   (bearer CRON_SECRET, dicek sebelum DB)
 ├─ di luar jendela operasional (konstanta env)?  → 204, tanpa query DB
 ├─ baca flag rollout + daftar user aktif cohort         (1 query)
 ├─ resolveEffectiveAttendanceBatch(users, [kemarin, hari ini, besok])
 │     jadwal efektif, absensi per sisi, cuti approved, izin, libur
 ├─ hitung 4 tahap per user/work_date di memori (computeReminderStagePlans)
 ├─ filter due ≤ now < expiry, lalu evaluateReminderEligibility
 ├─ emitNotificationBulk(...)  key = attendance-reminder:{workDate}:{stage}
 │     unique (user_id, event_key) → ON CONFLICT = sudah terkirim
 └─ processPushDeliveries({ eventIds: baru dibuat, limit: N })   (inline)
```

Komponen reuse: `computeReminderStagePlans`, `evaluateReminderEligibility`, `deriveLocalLeaveContext`, `resolveEffectiveAttendanceBatch`, `buildAttendanceReminderEventKey`, `emitNotificationBulk`, guard pra-kirim di push queue.

### 4.2 Properti reliabilitas

| Properti | Mekanisme |
| --- | --- |
| Dedup | Unique `(user_id, event_key)` di `notification_events`. Tick paralel aman. |
| Expiry | Emit hanya bila `due ≤ now < expiry`. Push queue tetap cek expiry, TTL web-push dan SW (existing). |
| Konkurensi | Tidak perlu lock run. Day lock tidak diperlukan karena guard pra-kirim memvalidasi ulang jam aktual. |
| Recovery | Tick yang terlewat ditutup tick berikutnya selama masih di dalam jendela expiry. Lewat expiry → tidak dikirim (benar menurut PO-07). |
| Perubahan jadwal | Dihitung ulang setiap tick dari jadwal live. Tahap yang sudah terkirim tidak diulang (satu event logis per tahap). Tahap yang belum due menyesuaikan otomatis. |
| Absensi sudah tercatat | Eligibility sebelum emit + guard sebelum kirim. |
| Audit | Log terstruktur per tick: jumlah kandidat, emitted, suppressed per alasan, tanpa PII. Event yang terkirim tercatat di `notification_events`. |

**Ditolak (C-24):** mekanisme menahan atau menggeser waktu/expiry delivery yang sudah antre. Guard pra-kirim cukup. Jika tidak eligible, delivery menjadi `suppressed`.

### 4.3 Cutover

1. Shadow: evaluator berjalan dengan `dryRun`, mencatat key yang **akan** dibuat, projection tetap emit. Bandingkan harian.
2. Cohort pilot: flag per user memilih emitter (`projection` atau `on_demand`). Satu emitter per user.
3. Karena key event sama di kedua jalur, peralihan di tengah hari tidak menyebabkan duplikat.
4. Rollback: kembalikan flag ke `projection`. Job projection untuk tahap yang sudah di-emit on-demand akan bertemu konflik key dan menjadi duplikat no-op.
5. Setelah semua cohort pindah: hentikan cron projection, hapus call site dirty, tabel 0088 read-only.

### 4.4 Estimasi query (13 pegawai, belum diukur)

| Tick | Saat ini (projection) | On-demand |
| --- | --- | --- |
| Idle | ≈5 statement | ≈15–18 statement (≈5 round-trip paralel) |
| Ada tahap due | ≈30–35 per job + ≈10 per delivery | ≈25 total + kirim inline |
| Horizon rebuild | ≈18–22 per 15 menit | Tidak ada |

On-demand tidak menghemat query per tick. Keuntungannya pada kebenaran (tanpa invalidasi) dan pengurangan kode.

## 5. Scheduler dan infrastruktur

### 5.1 Jendela operasional

Turunkan dari Shift Pool aktif: `[min(jam masuk) − 15 menit, max(jam masuk) + 40 menit]` dan `[min(jam pulang) + 5 menit, max(jam pulang) + 40 menit]`. Untuk default:

| Hari | Jendela masuk | Jendela pulang | Tick (5 menit) |
| --- | --- | --- | --- |
| Senin–Jumat | 08.45–09.40 | 16.05–16.40 | ±20 |
| Sabtu–Minggu | 07.45–08.40 | 17.05–17.40 | ±20 |

Sekitar 600 tick/bulan dibanding 43.200 per menit 24/7. Jendela disimpan sebagai konfigurasi scheduler dan konstanta env, sehingga route dapat menolak tick di luar jendela tanpa membangunkan DB. Saat admin menyimpan shift yang menghasilkan due di luar jendela, UI menampilkan peringatan "Reminder untuk shift ini memerlukan perluasan jadwal scheduler". Perluasan dilakukan operator.

### 5.2 Kandidat scheduler

| Opsi | Kelebihan | Kekurangan | Status |
| --- | --- | --- | --- |
| Hostinger cron (hPanel) | Sudah dibayar, sudah dipakai untuk storage bridge | Interval minimum tidak terdokumentasi. Single plan maks 2 job. Perlu skrip `curl` dengan secret di server shared. | **Spike wajib** |
| cron-job.org | Gratis, per menit, riwayat eksekusi, notifikasi gagal | Pihak ketiga memegang bearer secret dan URL | **Spike wajib**, cek terms |
| Cloudflare Workers Cron | Andal, gratis 5 trigger | Akun/infra baru, 10 ms CPU (cukup untuk `fetch`) | Alternatif |
| GitHub Actions schedule | Gratis | Best-effort, delay 15+ menit dilaporkan, min 5 menit | **Tidak direkomendasikan** untuk reminder |
| Vercel Cron Hobby | Native | Sekali per hari | **Tidak memenuhi** |
| Vercel Pro | Native per menit | Biaya | Hanya bila free-tier gagal |

Rekomendasi: primer Hostinger (bila spike membuktikan ≤5 menit dan akurasi ±60 detik), cadangan cron-job.org. Keduanya memanggil endpoint yang sama dan aman bila tumpang tindih karena dedup berbasis key.

### 5.3 Push global

- Kirim inline: setelah transaksi producer commit, panggil `processPushDeliveries({ eventIds })` secara best-effort memakai `after()` dari Next.js, dengan batas waktu singkat.
- Worker sapuan `/api/cron/push-deliveries` setiap 15 menit di jam kerja dan setiap jam di luar jam kerja untuk retry dan delivery yang terlewat.
- Hapus `count(*)` tanpa syarat dari jalur idle worker push.
- Keputusan ini mengubah D-03 lama (worker per menit) dan perlu persetujuan Codex/pemilik (OD-08).

### 5.4 Pengukuran wajib (pilot)

Neon active time dan CU-jam per hari, jumlah invocation Vercel per route, durasi p95 tick, due→send p95, jumlah reminder expired tanpa kirim, duplikat (target 0). Bandingkan dengan baseline 7 hari sebelum pilot.

## 6. Koreksi

- Pertahankan state `diajukan → disetujui | ditolak | dibatalkan`, overlay per sisi, events, audit, lock.
- AF-09: cek basis hanya untuk approve.
- AF-10: approver null → "Perlu penetapan approver". Reassign dilarang bagi pemohon. Notifikasi approver lama.
- Window 30 hari kalender, termasuk hari ini, dihitung saat submit (sudah sesuai PO-05).
- Koreksi untuk hari di luar jadwal (PO-01): diizinkan bila ada absensi pada tanggal itu. Rekomendasi, butuh konfirmasi PO bersama OD-04.

## 7. Migrasi (expand → validate → cutover → cleanup)

| Tahap | Isi | Reversible |
| --- | --- | --- |
| E1 | 0084–0089 ke staging/production (G-02) | Ya (aditif, flag off) |
| E2 | `attendance_schedule_overrides`, `attendance_clock_sides`, kolom `final_ends_at`, `archived_at` lokasi | Ya (aditif) |
| V1 | Golden parity resolver, mapping roster, backfill sisi clock dari kolom legacy (idempotent) | Ya |
| C1 | Flag: clock menulis sisi + dual-write legacy | Ya, flag |
| C2 | Flag: evaluator on-demand per cohort | Ya, flag |
| C3 | UI admin baru, roster/legacy dialog disembunyikan | Ya, flag |
| X1 | Hapus kode projection, dirty, roster, legacy location actions | Revert commit |
| X2 | Drop tabel 0088 dan roster | **Tidak**. Persetujuan terpisah, setelah masa replay 7 hari dan retensi audit disetujui |

Nomor migrasi baru dipilih setelah sinkron dengan `origin/main` terbaru. Gunakan runner SQL eksplisit dan ledger `arka_feature_migrations` sesuai [DATA_MIGRATION](../../attendance-notifications/DATA_MIGRATION.md). Jangan memakai `npm run db:migrate` (`drizzle-kit push --force`).
