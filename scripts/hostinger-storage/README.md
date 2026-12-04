# Panduan Pemasangan ARKA Storage Bridge di Hostinger (hPanel)

Paket ini memungkinkan **ARKA (di Vercel)** menyimpan dokumen arsip privat (`surat-masuk`, `surat-keluar`, `honorarium`, `tft`, `projects`, `announcements`) ke **Shared Hosting Hostinger** secara aman menggunakan **HMAC-SHA256 Signed URL**, sementara aset gambar/publik (`system-identity`, `avatars`, `certificate-templates`) tetap di **Cloudinary** (`STORAGE_PROVIDER=hybrid`).

---

## Arsitektur Singkat

1. **Upload:** Vercel mengirim file ke `https://storage.domain-anda.com/index.php?action=upload` dengan header signature HMAC (`X-Storage-Timestamp` + `X-Storage-Signature`). PHP menyimpannya di luar `public_html`.
2. **Download / Preview:** User membuka `/api/files/hosted/...` di ARKA -> Vercel memverifikasi login & RBAC folder -> Vercel mengarahkan (`302 Redirect`) ke Signed URL Hostinger berumur 60 detik -> file diunduh langsung dari Hostinger (hemat bandwidth Vercel & bebas batas respons 4,5 MB Vercel).

---

## Langkah 1: Buat Subdomain di hPanel Hostinger

1. Login ke **hPanel Hostinger** -> menu **Domains** -> **Subdomains**.
2. Buat subdomain khusus, misalnya: `storage.iai-jakarta.or.id`.
   - Biarkan folder default (biasanya `/home/uXXXXXX/domains/iai-jakarta.or.id/public_html/storage`).
3. Pastikan **SSL (HTTPS)** aktif untuk subdomain tersebut di menu **Security -> SSL**.

---

## Langkah 2: Buat Folder Penyimpanan Privat (Di Luar `public_html`)

1. Buka **Files -> File Manager** di hPanel.
2. Pergi ke root akun Anda: `/home/uXXXXXX/` (satu tingkat di atas `domains/` atau `public_html/`).
3. Buat folder baru bernama **`arka-storage`**.
   - Path lengkapnya akan menjadi: `/home/uXXXXXX/arka-storage`.
   - Karena berada di luar `public_html`, file di dalamnya **tidak bisa diakses langsung** dari internet tanpa Signed URL.

---

## Langkah 3: Upload File Bridge ke Subdomain

1. Masuk ke folder document root subdomain `storage` (mis. `public_html/storage/`).
2. Upload 3 file dari folder `scripts/hostinger-storage/` ini:
   - `index.php`
   - `.htaccess`
   - `config.example.php` -> lalu **rename** menjadi **`config.php`**.
3. Generate secret acak 64 karakter hex (bisa lewat terminal lokal: `openssl rand -hex 32` atau password generator).
4. Edit `config.php` di File Manager hPanel:
   - Isi `'secret'` dengan secret acak tersebut.
   - Isi `'storage_root'` dengan path absolut folder privat pada Langkah 2 (contoh: `/home/u123456789/arka-storage`).
5. Pastikan versi PHP minimal **PHP 8.0+** di hPanel (**Advanced -> PHP Configuration**), serta `upload_max_filesize` dan `post_max_size` minimal **16M** (cukup untuk batas 10 MB ARKA).

---

## Langkah 4: Verifikasi Bridge Hidup

Buka di browser:
```
https://storage.domain-anda.com/index.php?action=health
```
Jika berhasil, browser akan menampilkan JSON:
```json
{"ok":true,"service":"arka-hostinger-storage","timestamp":1733290000}
```
Pastikan juga membuka `https://storage.domain-anda.com/config.php` menghasilkan **403 Forbidden** (terblokir oleh `.htaccess`).

---

## Langkah 5: Set Environment Variable di Vercel

Buka dashboard **Vercel** -> Project ARKA -> **Settings -> Environment Variables**, tambahkan/ubah:

| Variable | Nilai |
| :--- | :--- |
| `STORAGE_PROVIDER` | `hybrid` *(atau `hosted` bila semua file ingin ke Hostinger)* |
| `STORAGE_ENV_PREFIX` | `prod` |
| `HOSTED_STORAGE_BASE_URL` | `https://storage.domain-anda.com` *(tanpa trailing slash)* |
| `HOSTED_STORAGE_SECRET` | *(secret yang sama persis dengan `config.php`)* |
| `HOSTED_STORAGE_SIGN_TTL_SECONDS` | `60` |
| `STORAGE_HYBRID_CLOUDINARY_FOLDERS` | `system-identity,avatars,certificate-templates` *(opsional, ini nilai default)* |

Pastikan env **Cloudinary** (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) tetap terisi jika memakai mode `hybrid`.

---

## Langkah 6: Redeploy & Uji dari ARKA

1. Redeploy aplikasi di Vercel agar env baru aktif.
2. Buka halaman **Pengaturan -> Sistem & Integrasi** di ARKA:
   - Cek **Status Infrastruktur**: pastikan `Provider aktif: hybrid`, `Cloudinary: Siap`, dan `Hostinger Storage Bridge: Siap`.
   - Klik **Upload Test** pada kartu **Test Koneksi -> Storage Provider**.
   - Pada mode `hybrid`, tombol ini akan menguji upload ke **Hostinger dan Cloudinary sekaligus** dan menampilkan kedua URL hasilnya.
3. Coba unggah 1 dokumen (mis. Surat Masuk / Lampiran Surat Keluar) lalu klik buka dokumennya — pastikan terbuka lancar lewat redirect Signed URL Hostinger.
