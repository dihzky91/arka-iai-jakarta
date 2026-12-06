# Panduan & Checklist Deploy Integrasi Semnas JKT → ARKA Projects

Dokumen ini menjadi panduan konfigurasi dan checklist deploy ke production untuk integrasi **Semnas JKT** (`semnas-jkt`) sebagai *master event publik* dengan modul **Projects ARKA** (`arka-iai-jakarta`) sebagai *ruang koordinasi internal*.

---

## 1. Ringkasan Endpoint & Alur

| Arah | Endpoint | Autentikasi | Fungsi |
|---|---|---|---|
| **Semnas → ARKA (Push)** | `POST /api/integrations/semnas/webhook` | Header `X-Semnas-Signature` (`HMAC-SHA256`) + `X-Semnas-Timestamp` (window 5 menit) + `X-Semnas-Delivery-Id` (*idempotency*) | Otomatis buat/update/soft-cancel Project di ARKA saat event, speaker, ticket tier, atau status registrasi berubah di Semnas |
| **ARKA → Semnas (Pull)** | `GET /api/internal/events` & `GET /api/internal/events/[id]` | Header `X-API-Key` (`SEMNAS_INTERNAL_API_KEY`) | Tombol **Sync Semnas** (backfill event lama) & tombol **Sync** per-project (fallback / refresh statistik) |

---

## 2. Checklist Deploy ke Production

### Tahap 1 — Migrasi Database ARKA Production
- [ ] Pastikan schema terbaru di `arka-iai-jakarta` sudah di-push ke database **production** ARKA:
  - Kolom baru di `projects`: `semnas_event_id` (partial unique index), `semnas_event_slug`, `semnas_last_synced_at`, `semnas_snapshot`
  - Kolom baru di `project_speakers`: `semnas_speaker_id`
  - Tabel baru: `semnas_webhook_logs`
- [ ] Jalankan migrasi dengan `DATABASE_URL` production:
  ```bash
  npm run db:migrate
  ```
- *(Catatan: tidak ada perubahan schema Prisma di `semnas-jkt`, sehingga tidak perlu migrasi database di Semnas.)*

### Tahap 2 — Generate Secret Production
Buat 2 string acak baru khusus production (minimal 32 karakter, jangan gunakan secret lokal). Contoh via Node.js:
```bash
node -e "console.log('WEBHOOK_SECRET=' + require('crypto').randomBytes(32).toString('base64')); console.log('INTERNAL_API_KEY=' + require('crypto').randomBytes(32).toString('base64'));"
```

### Tahap 3 — Pasang Environment Variables di Production (Vercel / Hosting)

> **Penting:** Gunakan domain production (`https://...`), **bukan** `localhost`, dan pastikan pasangan secret **persis sama** di kedua aplikasi tanpa spasi tambahan.

#### A. Di ARKA Production (`arka-iai-jakarta`)
- [ ] `SEMNAS_API_BASE_URL` = `https://<domain-semnas-production>` *(tanpa `/` di akhir)*
- [ ] `SEMNAS_WEBHOOK_SECRET` = `<WEBHOOK_SECRET>`
- [ ] `SEMNAS_INTERNAL_API_KEY` = `<INTERNAL_API_KEY>`
- [ ] *(Opsional)* `SEMNAS_SYSTEM_USER_ID` = `<user-id-admin-arka-production>` *(jika dikosongkan, otomatis memakai akun admin pertama di database)*

#### B. Di Semnas Production (`semnas-jkt`)
- [ ] `ARKA_WEBHOOK_URL` = `https://<domain-arka-production>/api/integrations/semnas/webhook`
- [ ] `ARKA_WEBHOOK_SECRET` = `<WEBHOOK_SECRET>` *(harus persis sama dengan `SEMNAS_WEBHOOK_SECRET` di ARKA)*
- [ ] `SEMNAS_INTERNAL_API_KEY` = `<INTERNAL_API_KEY>` *(harus persis sama dengan `SEMNAS_INTERNAL_API_KEY` di ARKA)*

### Tahap 4 — Urutan Deploy
1. [ ] **Deploy `arka-iai-jakarta` terlebih dahulu** (pastikan Tahap 1 & 3A sudah selesai) agar endpoint `/api/integrations/semnas/webhook` sudah aktif di production.
2. [ ] **Deploy `semnas-jkt`** (pastikan Tahap 3B sudah terpasang).

---

## 3. Verifikasi Pasca-Deploy

1. [ ] **Backfill event lama:** Buka `https://<domain-arka-production>/projects` sebagai Admin → klik tombol **Sync Semnas** → pastikan event-event Semnas muncul dengan badge `Semnas`, `0/4 tugas` default, dan anggota Admin.
2. [ ] **Uji webhook otomatis (Create/Edit):** Buat 1 event draft (atau edit judul/tanggal/lokasi event) di Semnas production → refresh `/projects` di ARKA production → pastikan otomatis masuk/ter-update **tanpa** klik Sync Semnas.
3. [ ] **Uji proteksi edit di ARKA:** Buka detail project yang ber-badge `Semnas` → klik **Edit** → pastikan field master Semnas (judul, jadwal, lokasi, pelaksanaan, SKP, kuota, harga) dalam status *read-only*, sementara `Tipe Project`, `Status`, `Deskripsi`, task, file, dan anggota tetap bisa dikelola.
4. [ ] **Uji hapus (Soft-Cancel):** Hapus event draft percobaan di Semnas → pastikan di ARKA project tersebut tidak terhapus, melainkan statusnya berubah menjadi **Dibatalkan**.

---

## 4. Troubleshooting Cepat

| Gejala | Penyebab Umum | Solusi |
|---|---|---|
| Toast `HTTP 401` saat klik **Sync Semnas** | `SEMNAS_INTERNAL_API_KEY` di ARKA ≠ di Semnas, atau server belum redeploy setelah ubah env | Samakan nilai `SEMNAS_INTERNAL_API_KEY` di kedua aplikasi lalu redeploy |
| Edit di Semnas tidak otomatis masuk ke ARKA | `ARKA_WEBHOOK_URL` salah, `ARKA_WEBHOOK_SECRET` ≠ `SEMNAS_WEBHOOK_SECRET`, atau ARKA belum deploy | Cek log server Semnas (`action: "arka-webhook"`) dan cek tabel `semnas_webhook_logs` di database ARKA |
| Error `Integrasi Semnas belum dikonfigurasi` | `SEMNAS_API_BASE_URL` atau `SEMNAS_INTERNAL_API_KEY` masih kosong di production | Isi env yang kurang di hosting ARKA lalu redeploy |
