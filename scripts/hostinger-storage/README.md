# Panduan Pemasangan & Pemeliharaan ARKA Storage Bridge di Hostinger (hPanel)

Paket ini menghubungkan **ARKA (Vercel)** dengan **Shared Hosting Hostinger** secara aman menggunakan **HMAC-SHA256** untuk mode `hybrid` (aset gambar/publik di Cloudinary, dokumen arsip di Hostinger) maupun `hosted`.

---

## Arsitektur (Bridge v2)

1. **Direct Signed Upload (`?action=direct_upload`):** Browser meminta tiket HMAC sementara dari `POST /api/storage/presign` (terproteksi login & RBAC) → browser mengirim file **langsung** ke `storage.iaijakarta.or.id` (bebas batas 4,5 MB Vercel, mendukung file hingga batas `max_file_bytes`). Bila bridge masih v1 dan file <= 3 MB, ARKA otomatis fallback lewat server.
2. **Server Upload & Cleanup (`?action=upload` & `?action=delete`):** Digunakan untuk upload dari server (stamping PDF QR, tes koneksi, fallback) serta auto-cleanup saat dokumen diganti/dihapus.
3. **Preview & Download (`?action=download`):** User membuka `/api/files/hosted/...` di ARKA → Vercel verifikasi login & RBAC → `302 Redirect` ke Signed URL Hostinger berumur 60 detik. Mendukung `?download=1` dan nama file asli yang bersih (otomatis menghapus prefix timestamp).
4. **Monitoring Kapasitas & File Yatim (`?action=stats`, `?action=list`, `?action=health`):** Admin dapat memantau latency bridge, jumlah file, total ukuran per folder, sisa disk, serta memindai & membersihkan file yatim (*orphan files*) langsung dari **Pengaturan → Sistem & Integrasi → Status Infrastruktur**.

---

## Struktur Folder di Hostinger

Karena subdomain `storage.iaijakarta.or.id` memiliki document root sendiri (`public_html/`):

```
/home/uXXXXXXXXX/domains/storage.iaijakarta.or.id/
├── arka-storage/            ← Folder privat penyimpanan file (DI LUAR public_html)
└── public_html/             ← Document root subdomain
    ├── index.php            ← Bridge PHP v2
    ├── config.php           ← Secret, storage_root, & allowed_origins (TIDAK di-commit ke Git)
    └── .htaccess            ← Blokir akses langsung ke config.php & file PHP lain
```

---

## Konfigurasi `config.php` (v2)

Pastikan `config.php` di `public_html/config.php` memiliki `allowed_origins` agar **Direct Upload** & **Preview Excel/DOCX/ZIP** dari ARKA lolos CORS:

```php
<?php
declare(strict_types=1);

return [
    // Harus IDENTIK dengan env HOSTED_STORAGE_SECRET di Vercel
    'secret' => 'ISI_SECRET_ACAK_ANDA',

    // Folder privat sejajar public_html (di luar webroot)
    'storage_root' => dirname(__DIR__, 1) . '/arka-storage',

    // Batas ukuran file maksimal (25 MB agar cukup untuk file proyek 20 MB)
    'max_file_bytes' => 25 * 1024 * 1024,

    // Toleransi selisih jam server Vercel <-> Hostinger (detik)
    'clock_skew_seconds' => 300,

    // Domain ARKA yang diizinkan melakukan Direct Upload & fetch preview (tanpa trailing slash)
    'allowed_origins' => [
        'https://arka.iaijakarta.or.id', // Ganti/tambahkan domain produksi ARKA Anda
        'http://localhost:6700',
    ],
];
```

Pastikan di hPanel (**Advanced → PHP Configuration**):
- Versi PHP minimal **8.0+**
- `upload_max_filesize` = **32M** (atau lebih)
- `post_max_size` = **32M** (atau lebih)

---

## Environment Variables di Vercel

| Variable | Nilai |
| :--- | :--- |
| `STORAGE_PROVIDER` | `hybrid` *(atau `hosted`)* |
| `STORAGE_ENV_PREFIX` | `prod` |
| `HOSTED_STORAGE_BASE_URL` | `https://storage.iaijakarta.or.id` |
| `HOSTED_STORAGE_SECRET` | *(sama persis dengan `config.php`)* |
| `HOSTED_STORAGE_SIGN_TTL_SECONDS` | `60` |
| `STORAGE_HYBRID_CLOUDINARY_FOLDERS` | `system-identity,avatars,certificate-templates` |

---

## Panduan Backup & Disaster Recovery (`arka-storage`)

Karena arsip surat, bukti honorarium, CV TFT, dan lampiran proyek disimpan di folder `arka-storage/` pada Hostinger, lakukan langkah pengamanan berikut:

### 1. Verifikasi Backup Otomatis hPanel Hostinger
- Buka **hPanel → Files → Backups → Files backups**.
- Pastikan jadwal backup otomatis aktif (harian pada paket Business/Cloud, mingguan pada paket Premium).
- Uji 1 kali tombol *Prepare to download* / *Browse* pada backup terbaru untuk memastikan folder `domains/storage.iaijakarta.or.id/arka-storage/` ikut ter-backup.

### 2. Cron Backup Arsip Mingguan (Opsional — Rekomendasi)
Tambahkan **Cron Job** di **hPanel → Advanced → Cron Jobs** (tipe *Custom*, jadwal mingguan mis. Minggu 02:00 WIB: `0 2 * * 0`) untuk membuat arsip terkompresi dengan retensi 4 minggu:

```bash
mkdir -p $HOME/arka-backups && tar -czf $HOME/arka-backups/arka-storage-$(date +\%Y-\%m-\%d).tar.gz -C $HOME/domains/storage.iaijakarta.or.id arka-storage && find $HOME/arka-backups -name "arka-storage-*.tar.gz" -mtime +28 -delete
```

### 3. Salinan Off-site Berkala
- Sebulan sekali, unduh file `.tar.gz` terbaru dari `$HOME/arka-backups/` lewat File Manager/FTP ke Google Drive organisasi atau Cloudflare R2 agar arsip tetap aman meskipun terjadi gangguan akun hosting.
