# ARKA F1 — Cron Hostinger dan Web Push staging

Catatan uji 12 Desember 2026 WIB. Keputusan rilis 13 Desember 2026 menetapkan `attendance_reminders=off` dan job Hostinger khusus reminder sudah dihapus. Langkah konfigurasi dan pengiriman di bawah berlaku ketika pengujian aktivasi dibuka kembali.

## Lingkungan

- Aplikasi berjalan di Vercel project `arka-iai-jakarta`. Branch `refactor/attendance-simplification` membuat deployment Preview. Kandidat yang diuji adalah commit `1351a29`. [Buka ARKA Preview](https://arka-iai-jakarta-git-refact-edd30e-niacman91-gmailcoms-projects.vercel.app)
- Preview memakai Neon staging `arka-pengembangan`. Migrasi `0090`–`0093` diterapkan melalui koneksi direct dengan ledger per transaksi. Smoke login dan Kelola Absensi lulus.
- Akun pilot sintetis adalah `f1-admin@example.invalid`. Web Push sudah diaktifkan untuk satu akun ini. Preview memakai mode reminder `shadow` dan cron Hostinger masih dry-run.
- Hostinger menjalankan jadwal dari hPanel situs `storage.iaijakarta.or.id`. Permintaan cron menuju alias Vercel Preview. File storage dan job WordPress tetap memakai konfigurasi masing-masing.

## Menyiapkan dan memeriksa cron

1. Di hPanel buka **Websites → Manage → Cron Job**, pilih **Kustom**, lalu isi perintah berikut. Ganti `<home-hosting>` dengan hasil `printf '%s\n' "$HOME"` di sesi SSH Hostinger.

   ```sh
   /bin/sh <home-hosting>/arka-cron/reminder-dry-run.sh
   ```

2. Jadwal staging yang terpasang adalah `*/5 * * * *`. Hostinger memakai UTC untuk jadwal cron. Untuk interval setiap lima menit, konversi jam tidak diperlukan.
3. Simpan skrip dan `staging.curl` di direktori `$HOME/arka-cron` di luar `public_html`. Pakai izin `700` untuk direktori dan `600` untuk file konfigurasi. Transfer konfigurasi melalui SCP. File ini memuat akses Preview dan bearer `CRON_SECRET` khusus Preview. Simpan nilainya di kanal privat pengelola.
4. Skrip dry-run memanggil endpoint seperti contoh berikut.

   ```sh
   #!/bin/sh
   set -eu
   exec curl --silent --show-error --fail-with-body --max-time 30 \
     --config "$HOME/arka-cron/staging.curl" \
     'https://arka-iai-jakarta-git-refact-edd30e-niacman91-gmailcoms-projects.vercel.app/api/cron/attendance-reminders?dryRun=1'
   ```

5. Di baris cron ARKA, klik **Lari sekarang → Lihat Output**. Hasil sukses berisi `"ok": true` dan `"dryRun": true`. Simpan waktu aktual dan metrik yang diperlukan. Jika menggunakan akses sementara, catat masa berlakunya tanpa nilai akses. Akses yang dipakai pada smoke test awal berlaku 48 jam.

Referensi pengaturan jadwal dan output tersedia di [panduan Cron Jobs Hostinger](https://www.hostinger.com/support/1583465-how-to-set-up-a-cron-job-at-hostinger/).

## Menguji Pengingat Absensi sampai HP

1. Masuk ke Preview dengan akun pilot. Di HP, buka **Profil → Aktifkan di perangkat ini** dan izinkan notifikasi. Pastikan perangkat muncul di **Perangkat Terdaftar**. Di **Preferensi Notifikasi**, cek Web Push utama dan **Pengingat Absensi**. Preferensi per jenis aktif secara bawaan selama Web Push utama aktif dan tidak ada override yang mematikannya.
2. Buat jadwal sintetis dan pasang ke akun pilot. Aktifkan rollout `attendance_management` dan `attendance_reminders` hanya untuk akun itu. Pilih tanggal kerja dengan sisi absensi yang masih kosong. Catatan Clock In/Out dari pengujian sebelumnya dapat dipertahankan dengan memilih tanggal lain.
3. Selaraskan jam uji dengan operator HP. Untuk shift mulai 09.00 WIB, pengingat masuk pertama jatuh tempo 08.45 WIB dan berhenti berlaku saat shift mulai. Pengingat masuk susulan jatuh tempo 09.30 WIB. Pengingat pulang jatuh tempo 5 dan 30 menit setelah jam pulang. Tiga tahap susulan tersebut punya jendela 10 menit, dengan batas tambahan sesuai jendela aksi yang berlaku.
4. Jalankan dry-run saat tahap jatuh tempo. Catat `shadow.dueCandidates` dan selisih terhadap proyeksi. `dueCandidates: 0` berarti tidak ada kandidat jatuh tempo pada saat evaluasi.
5. Untuk pengiriman nyata, set `ATTENDANCE_REMINDER_MODE=on-demand` khusus Preview branch dan redeploy. Setelah deployment aktif, gunakan job uji Hostinger yang memanggil `GET /api/cron/attendance-reminders` lalu `GET /api/cron/push-deliveries`, dengan autentikasi Preview yang sama. Jalankan worker setelah panggilan reminder berhasil. Gunakan satu job pengirim untuk cohort uji.
6. Pindahkan ARKA ke latar belakang dan kunci layar. Catat jam due, tick Hostinger, hasil worker, dan waktu notifikasi tampil di HP. Ketuk notifikasi dan pastikan tautannya membuka Preview. Ulangi pada jendela yang sama untuk memeriksa deduplikasi. Uji juga tick terlewat dan pemulihan sebelum expiry.
7. Setelah sesi, kembalikan job ke dry-run. Catat mode rollout dan status antrean, lalu cabut akses Preview sementara jika sudah selesai dipakai.

Simpan hasil uji dengan format berikut.

```text
Commit dan deployment
Tanggal kerja dan tahap reminder
Jam due, tick Hostinger, worker, dan notifikasi HP (WIB)
Delay due → HP
Metrik emitted, accepted, duplicate, expired, failed, retry
Tautan notifikasi membuka Preview
Hasil dan tindak lanjut
```

## Masalah yang pernah muncul

- **HTTP 302 ke Vercel SSO** menunjukkan Hostinger mencapai Vercel. Lengkapi akses untuk alias Preview jika panggilan berhenti di proteksi itu.
- **HTTP 401 JSON dari ARKA** menunjukkan request sudah mencapai route. Periksa kecocokan bearer dengan `CRON_SECRET` pada deployment Preview yang aktif.
- **Layanan Web Push sementara tidak tersedia** muncul saat rollout akun masih `off` atau konfigurasi VAPID belum siap. Pada uji ini, rollout `notification_push` diaktifkan dalam mode pilot untuk akun sintetis.
- **Registration failed - push service error** muncul saat Chrome gagal membuat langganan. Pada HP uji, pendaftaran berhasil setelah beralih dari Wi‑Fi ke data seluler.
- **Gagal melakukan Clock In setelah redeploy** tercatat sebagai `Failed to find Server Action` dari tab lama. Muat ulang penuh Dashboard sebelum mencoba lagi.

## Bukti dan gate rilis

- **Lulus** — Hostinger memanggil endpoint dry-run dan mendapat JSON `ok=true`, `dryRun=true`.
- **Lulus** — Chrome Android mendaftarkan satu perangkat aktif. Uji Web Push manual pada 23.31 WIB menghasilkan `claimed=1`, `accepted=1`, `retry=0`, `failed=0`. Operator melihat notifikasi di HP.
- **Ditunda sampai aktivasi** — Pengingat Absensi nyata melalui Hostinger, pengukuran jeda pengiriman dan recovery.
- **UAT rilis** — Bukti Clock Out WFH sudah diterima. Lihat tracker untuk status Penugasan, koreksi, dan tombol **Simpan jadwal** saat banner PWA tampil di HP.
- **Terbuka** — rollback B1-D2 dengan fallback yang mempertahankan AF-06/AF-07, preflight skema dan binding Production, serta persetujuan rilis. Merge ke `main` memicu deployment Production.

Rujukan repo untuk pemeliharaan dokumen: `docs/planned/attendance-simplification/PROGRESS.md`, `DEPLOYMENT_RUNBOOK.md`, dan `DECISION_LOG.md`.
