# Rencana Integrasi `academy.iaijakarta.or.id` (WordPress) ↔ Arka

- **Status:** Planned (Ditunda untuk review & eksekusi bertahap)
- **Tanggal Penyusunan:** 17 November 2026
- **Target Domain:** `https://academy.iaijakarta.or.id` (WordPress, Hostinger) ↔ Arka (`arka-iai-jakarta`)
- **Cakupan Program:** Brevet AB, Brevet C, dan BFA

---

## 1. Tujuan & Posisi Sistem

Menghilangkan input data ganda dan sinkronisasi manual antara portal publik WordPress dengan sistem operasional internal Arka:

| Sistem | Peran | Fungsi Utama |
|---|---|---|
| **WordPress (`academy.iaijakarta.or.id`)** | **Front-Office / Portal Peserta** | Etalase pelatihan, pendaftaran & pembayaran (WooCommerce/Fluent Forms/MEC), LMS & ujian online (LearnDash), portal member (BuddyBoss/MyPortal). |
| **Arka (`arka-iai-jakarta`)** | **Back-Office / Single Source of Truth** | Penjadwalan kelas & sesi (`jadwal-otomatis`), manajemen peserta (`peserta_kelas`), jadwal & rekap nilai ujian (`jadwal-ujian`), keuangan (`invoices`/`kuitansi`), penomoran & verifikasi sertifikat (`sertifikat`), notifikasi WhatsApp/Email. |

---

## 2. Profil Teknis Saat Ini (Berdasarkan Site Health WP & Schema Arka)

### 2.1 Ekosistem WordPress (`academy.iaijakarta.or.id`)
- **Core & Server:** WordPress 7.1.4, PHP 8.3.36, LiteSpeed, MariaDB 11.8.9 (Hostinger), 6.452 users.
- **Theme & Portal:** BuddyBoss Theme (`2.13.1`) + BuddyBoss Platform/Pro + `MyPortal Dashboard — Student Portal`.
- **LMS & Nilai Ujian:**
  - `LearnDash LMS` (`5.0.5`) — 64 courses, 553 lessons, 1.416 quizzes, 749 enrolled users.
  - `Gradebook by LearnDash` (`4.3.2`) — 43 gradebooks, `grade_display_mode: letter` (nilai huruf).
  - `LearnDash Live Quiz Monitor`, `Learndash Dashboard`, `Frontend Course Dashboard`.
- **Pendaftaran, Event & Pembayaran:**
  - `WooCommerce` (`11.0.1`) + `LearnDash LMS - WooCommerce Integration`.
  - `Deposits & Partial Payments for WooCommerce - Pro` (mendukung DP / cicilan).
  - `Checkout Field Editor and Manager for WooCommerce - Pro`.
  - `PDF Invoices & Packing Slips for WooCommerce` (+ Pro).
  - `Modern Events Calendar` (MEC) + `MEC Frontend Bookings` + `MEC Ticket and Invoice`.
  - `Fluent Forms` + `Fluent Forms Pro Add On Pack` + `Fluent Forms Frontend Admin Dashboard`.
- **Otomasi, Tabel & Custom Code yang Sudah Ada:**
  - `Uncanny Automator` + `Uncanny Automator Pro`.
  - `Ninja Tables` + `Ninja Tables Pro`.
  - `FInAI Integration` (`1.8.0`) — custom plugin.
  - Code Snippets relevan:
    - `snippet-60: wp-snippet-expose-orders`
    - `snippet-51: fluent form database`
    - `snippet-52: Rekap Nilai` & `snippet-54: style Nilai Peserta`
    - `snippet-45: blokir ujian`
    - `snippet-43: Frontend Essay Grading`, `snippet-44: manual grade`, `snippet-58: Highest Score per lesson`
    - `snippet-50: LearnDash Frontend Course Calendar`

### 2.2 Modul Terkait di Arka (`src/server/db/schema.ts`)
- **Pelatihan & Peserta:** `programs`, `class_types`, `kelas_pelatihan`, `class_sessions`, `peserta_kelas`, `absensi_pelatihan`.
- **Ujian & Nilai:** `jadwal_ujian`, `kelas_ujian`, `materi_ujian`, `absensi_ujian`, `nilai_ujian` (`nilai: varchar(2)`, `mata_pelajaran`, `is_perbaikan`), `ujian_susulan_peserta`.
- **Keuangan:** `invoices`, `kuitansi`.
- **Sertifikat & Verifikasi:** `certificate_batches`, `certificate_items`, `participants`, `/verifikasi/[noSertifikat]`, `/api/verifikasi/[noSertifikat]`.
- **Notifikasi & Evaluasi:** `whatsapp_message_templates`, `whatsapp_message_logs`, `/api/whatsapp`, `email_templates`, `/evaluasi/[token]`.

---

## 3. Rancangan 5 Modul Integrasi

### Modul 1: Sinkronisasi Pendaftar & Pembayaran (WP → Arka)
- **Alur:** Order WooCommerce (`processing` / `completed` / `partial-payment`) atau submit Fluent Forms / MEC Booking memicu webhook ke Arka.
- **Endpoint Arka (rencana):** `POST /api/integrations/wp/peserta`
- **Mapping Data:**
  - Data peserta (`nama`, `email`, `telepon`, `nomorPeserta`) → `peserta_kelas`.
  - Produk/Course/Event WP → mapping ke `kelas_pelatihan.id`.
  - Status bayar/cicilan → `invoices` / `kuitansi` (atau catatan status pembayaran).
- **Mekanisme WP:** WooCommerce Webhook / Uncanny Automator Pro, atau perluas `snippet-60: wp-snippet-expose-orders` / `FInAI Integration`.
- **Side-effect Arka:** Kirim konfirmasi pendaftaran & tagihan otomatis via `api/whatsapp` / email.

### Modul 2: Sinkronisasi Nilai Ujian (LearnDash Gradebook ↔ Arka `nilai_ujian`)
- **Kesesuaian Format:** LearnDash Gradebook sudah memakai `grade_display_mode: letter`, selaras dengan kolom `nilai_ujian.nilai` (`varchar(2)`) di Arka.
- **Alur WP → Arka:** Saat quiz/gradebook selesai di LearnDash, webhook (via Uncanny Automator Pro atau custom endpoint) mengirim nilai per mata pelajaran ke `POST /api/integrations/wp/nilai-ujian` di Arka → Arka menghitung `statusAkhir` kelulusan di `peserta_kelas`.
- **Alur Arka → WP:** Nilai ujian susulan/perbaikan yang diinput admin di Arka diekspos melalui `GET /api/public/nilai` (terproteksi token/identitas peserta) untuk ditampilkan di `MyPortal Dashboard` / `BuddyBoss` / `Ninja Tables Pro`.

### Modul 3: Otomatisasi Aturan Blokir Ujian (Arka → WP `snippet-45`)
- **Alur:** Sebelum peserta membuka ujian di LearnDash, `snippet-45: blokir ujian` memanggil `GET /api/integrations/wp/exam-eligibility?email=...&kelas=...` di Arka.
- **Logika Arka:** Mengecek syarat minimum kehadiran di `absensi_pelatihan` dan status pelunasan cicilan di `invoices`/`kuitansi`.

### Modul 4: Publikasi Jadwal Pelatihan Real-Time (Arka → WP)
- **Alur:** Admin cukup mengelola jadwal kelas di modul `jadwal-otomatis` Arka.
- **Endpoint Arka (rencana):** `GET /api/public/jadwal-pelatihan` (mengembalikan daftar kelas Brevet AB, C, BFA aktif beserta tanggal sesi, jam, dan kuota).
- **Konsumsi di WP:** Ditampilkan via shortcode / Ninja Tables Pro / kalender kursus agar tidak ada perbedaan jadwal antara Arka dan `academy.iaijakarta.or.id`.

### Modul 5: Penerbitan & Verifikasi E-Sertifikat (Arka → WP)
- **Kondisi:** Modul `sertifikat` Arka sudah lengkap dengan penomoran batch dan endpoint `/api/verifikasi/[noSertifikat]`.
- **Integrasi:**
  - Nomor & link verifikasi sertifikat yang diterbitkan di Arka dikirim ke peserta via WhatsApp/Email dan dapat disinkronkan ke profil `BuddyBoss` / `MyPortal Dashboard`.
  - Di `academy.iaijakarta.or.id` dipasang halaman/widget **"Cek Keaslian Sertifikat"** yang memanggil `/api/verifikasi/[noSertifikat]` milik Arka.

---

## 4. Standar Keamanan & Teknis Integrasi

1. **Autentikasi Antar-Server:** Setiap endpoint `/api/integrations/wp/*` wajib memverifikasi header `X-Arka-Signature` (HMAC-SHA256) atau `Authorization: Bearer <WP_INTEGRATION_SECRET>` yang disimpan di `.env.local` dan `wp-config.php`.
2. **Idempotency:** Simpan `external_order_id` / `wp_submission_id` agar webhook yang terkirim ulang tidak membuat data peserta/invoice ganda.
3. **Resilience:** Gunakan logging error integrasi di Arka agar jika ada payload gagal (misal mapping kelas belum dibuat), admin bisa melakukan *retry* dari dashboard Arka.

---

## 5. Urutan Implementasi & Prasyarat Saat Mulai Dikerjakan

### Fase Implementasi yang Disarankan
1. **Fase 1 (Quick Win):** Audit `snippet-60: wp-snippet-expose-orders` dan `FInAI Integration` → bangun Webhook Pendaftaran (`WP → Arka peserta_kelas`).
2. **Fase 2:** Endpoint Jadwal Pelatihan (`Arka → WP`) & Widget Verifikasi Sertifikat (`/api/verifikasi/[noSertifikat]`).
3. **Fase 3:** Sinkronisasi Nilai Ujian (`LearnDash Gradebook ↔ Arka nilai_ujian`) & Cek Kelayakan Ujian (`snippet-45`).

### Hal yang Perlu Disiapkan Saat Review Nanti
- [ ] Cek isi kode `snippet-60: wp-snippet-expose-orders` dan plugin `FInAI Integration` di WP untuk melihat apakah sudah ada endpoint/konvensi yang bisa langsung dipakai ulang.
- [ ] Ekspor struktur JSON form pendaftaran di **Fluent Forms** (Brevet AB, Brevet C, BFA) dan daftar produk **WooCommerce** untuk pemetaan `kelas_pelatihan.id`.
- [ ] Tentukan aturan mapping nama produk/course WP ke kode program/kelas di Arka (`programs` & `class_types`).
