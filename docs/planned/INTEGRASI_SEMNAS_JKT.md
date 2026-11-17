# Rencana Integrasi `seminar.iaijakarta.or.id` (`semnas-jkt`) ↔ Arka

- **Status:** Planned (Menunggu review sebelum implementasi)
- **Tanggal Penyusunan:** 17 November 2026
- **Repo Terkait:**
  - `D:\Antigravity\semnas-jkt` (`seminar.iaijakarta.or.id` — Next.js + Prisma)
  - `D:\Antigravity\arka-iai-jakarta` (Arka — Next.js + Drizzle ORM + Neon PostgreSQL)

---

## 1. Prinsip Arsitektur: On-Demand Sync (Hemat Compute Neon)

Untuk menjaga pemakaian *compute hours* Neon PostgreSQL tetap minimal:
1. **Tidak ada polling / cron otomatis di background.**
2. **Manual Trigger (Pull on-demand):** Penarikan data dari `semnas-jkt` ke Arka hanya berjalan saat admin menekan tombol **"Tarik Data"** per event di dashboard Arka (atau 1x trigger saat event selesai).
3. **Batch Upsert:** Seluruh peserta dalam 1 event diproses sekaligus dalam **1 transaksi database** (`INSERT ... ON CONFLICT DO UPDATE`), sehingga koneksi Neon hanya aktif 1–2 detik per sinkronisasi lalu kembali *idle/suspend*.
4. **Delta Sync:** Menggunakan parameter `updatedSince` berdasarkan log sinkronisasi terakhir agar penarikan ulang hanya memproses perubahan terbaru.

---

## 2. Profil Teknis Kedua Sistem

### 2.1 `semnas-jkt` (`prisma/schema.prisma`)
- **Event & Jadwal:** `Event`, `Agenda`, `CheckInSession`, `ParticipantSessionCheckIn`.
- **Peserta & Tiket:** `Participant`, `TicketTier`, `Voucher`, `SponsorSubmission`, `ParticipantStrike`.
- **Narasumber & Evaluasi:** `Speaker`, `EvaluationForm`, `Evaluation`.
- **Sertifikat & Surat:** `Certificate`, `PanelistCertificate`, `DocumentNumber`, `VipInvitation`.
- **Admin:** `AdminUser` (NextAuth).

### 2.2 Arka (`src/server/db/schema.ts`)
- **Internal People:** `people_link` saat ini hanya menghubungkan `ppl_narasumber`, `instructors`, dan `users` (bukan peserta eksternal).
- **Modul Terkait Lainnya:** `events`, `participants`, `certificate_batches`, `certificate_items`, `nomor_surat_counter`, `pejabat_penandatangan`, `invoices`, `kuitansi`, `calendar_events`, `ppl_kegiatan`, `ppl_narasumber`, `ppl_kuesioner_response`.

---

## 3. Rancangan Implementasi Prioritas (Fase 1: CRM Peserta & Riwayat Seminar)

### 3.1 Sisi `semnas-jkt` — Read-Only Export API
Membuat 2 endpoint terproteksi (`Authorization: Bearer <ARKA_SYNC_SECRET>`):

1. `GET /api/integrations/arka/events`
   - Mengembalikan daftar `Event` (id, slug, judul, tanggal mulai/selesai, status, jumlah peserta paid/checked-in).
2. `GET /api/integrations/arka/events/[eventId]/export?updatedSince=<ISO>`
   - Mengembalikan JSON ringkas untuk 1 event:
     - Metadata `Event`.
     - Daftar `Participant` (nama, email, no HP, instansi, status member IAI, tier tiket, status pembayaran, status hadir, nomor sertifikat).
     - Daftar `Speaker` (nama, institusi, peran/topik).

### 3.2 Sisi Arka — Skema Database Ringkas
Menambahkan 3 tabel baru di `src/server/db/schema.ts`:

1. **`crm_contacts`** (Master kontak eksternal lintas program)
   - `id`, `email` (unique, lowercase), `nama`, `telepon`, `instansi`, `statusAnggotaIai`, `sumberPertama` (`semnas` / `academy` / `arka`), `createdAt`, `updatedAt`.
2. **`crm_contact_activities`** (Riwayat partisipasi kegiatan)
   - `id`, `contactId` (FK → `crm_contacts.id`), `sumber` (`semnas` / `academy` / `brevet`), `externalEventId`, `externalParticipantId`, `namaKegiatan`, `tanggalKegiatan`, `statusBayar`, `statusHadir`, `nomorSertifikat`, `createdAt`, `updatedAt`.
   - Unique index pada `(sumber, externalEventId, externalParticipantId)` untuk menjamin *idempotency*.
3. **`integration_sync_logs`** (Pencatat sinkronisasi)
   - `id`, `source` (`semnas`), `externalEntityId` (`eventId`), `lastSyncedAt`, `recordsProcessed`, `status`, `triggeredBy` (FK → `users.id`), `errorMessage`.

### 3.3 Engine Sync & UI Trigger di Arka
- **Server Action:** `syncSemnasEventAction(eventId)`
  1. Cek `lastSyncedAt` di `integration_sync_logs`.
  2. Fetch JSON dari `semnas-jkt` (`/api/integrations/arka/events/[eventId]/export`).
  3. Jalankan **batch upsert** ke `crm_contacts` dan `crm_contact_activities` dalam 1 transaksi Drizzle.
  4. Simpan log terbaru ke `integration_sync_logs`.
- **UI Dashboard:** Halaman/panel **Integrasi → Seminar** (atau tab di `People`):
  - Menampilkan daftar event dari `semnas-jkt`, jumlah peserta, dan waktu sync terakhir.
  - Tombol **"Tarik Data"** per event dengan *loading lock* agar tidak terklik ganda.

---

## 4. Pengembangan Lanjutan (Fase Berikutnya — Opsional)

Setelah Fase 1 berjalan stabil, integrasi berikut dapat ditambahkan dengan pola trigger yang sama:

1. **Sinkronisasi Narasumber & Evaluasi (`Speaker`, `Evaluation` → `ppl_narasumber`, `ppl_kuesioner_response`)**
   - Menyatukan rekam jejak pembicara seminar ke bank narasumber PPL di Arka serta memicu draf honorarium di `keuangan/honorarium`.
2. **Rekap Keuangan & Sponsor (`Participant` paid, `SponsorSubmission` → `keuangan`)**
   - Menarik ringkasan transaksi tiket & sponsor per event ke `keuangan/laporan` Arka.
3. **Penomoran Sertifikat & Surat VIP Terpusat (`DocumentNumber`, `VipInvitation` ↔ `sertifikat`, `nomor-surat`)**
   - Mengambil nomor resmi dari counter Arka dan mendaftarkan sertifikat seminar ke portal verifikasi satu pintu (`/verifikasi/[noSertifikat]`).
4. **Sinkronisasi Kalender Event (`Event` → `calendar_events`)**
   - Menampilkan jadwal seminar nasional di kalender internal Arka.

---

## 5. Prasyarat & Keamanan Sebelum Eksekusi

- [ ] Tambahkan `ARKA_SYNC_SECRET` (random 32+ byte hex) di `.env.local` / Vercel pada kedua project (`semnas-jkt` dan `arka-iai-jakarta`).
- [ ] Tambahkan `SEMNAS_API_BASE_URL=https://seminar.iaijakarta.or.id` di environment Arka.
- [ ] Pastikan normalisasi email (`trim().toLowerCase()`) diterapkan konsisten agar tidak terjadi duplikasi kontak di `crm_contacts`.
