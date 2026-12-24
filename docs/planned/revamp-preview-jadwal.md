# JAD-UI-01 — Preview Buat Kelas Baru

Pemilik menyetujui arah desain dan batas beban pada 24 Desember 2026. Atas permintaan pemilik, Codex mengimplementasikan unit ini secara lokal. Verifikasi integrasi masih terbuka.

Pertahankan form kiri dan preview otomatis kanan. Rapikan jarak, pastikan panel tetap di bawah topbar, dan pertahankan scroll daftar independen. Prioritaskan daftar per bulan, filter lokal dan dialog perbesar. Kalender opsional di luar unit pertama.

Di `src/components/jadwal-otomatis/FormBuatKelasOtomatis.tsx`, gunakan kembali `simulation` dan `timelineRows`. Perubahan tampilan tidak boleh memicu `simulateSchedule`, navigasi, refresh, polling, fetch, atau Server Action. Pertahankan alur `createKelasOtomatis`. Tanpa perubahan server, skema, cache atau dependensi.

## Bukti sebelum persetujuan hasil

- Bandingkan build sebelum dan sesudah dengan fixture sintetis dan urutan input identik. Catat request, pemanggilan fungsi, query dan hasil simulasi saat membuka halaman, mengubah tanggal, menambahkan eksklusi dan menyimpan di lingkungan uji terisolasi.
- Pastikan filter dan perbesar menghasilkan nol request tambahan dan tidak menghitung ulang simulasi. Uji posisi panel, scroll, fokus dialog dan layar kecil.
- Target tanpa tambahan Neon CU dan Vercel Fluid CPU. Bandingkan metrik lingkungan uji yang disetujui dengan beban dan durasi setara. Tandai belum terverifikasi bila metrik tidak tersedia atau tidak cukup rinci. Jumlah request saja tidak membuktikan konsumsi CPU.
- Sertakan diff, perintah uji, exit code dan gap untuk review. Tinjau setiap potensi tambahan beban sebelum melanjutkan. Persetujuan ini tidak mencakup operasi production.

## Progres 24 Desember 2026

Diff lokal di src/components/jadwal-otomatis mencakup FormBuatKelasOtomatis.tsx (grid, jarak, posisi panel), SchedulePreview.tsx (daftar bulanan, filter lokal dan dialog) dan SchedulePreview.test.tsx (fixture sintetis). Mesin simulasi dan penyimpanan tidak diubah.

- npm test -- SchedulePreview (exit 0), satu tes jsdom lulus. Filter termasuk hari campuran, dialog, Escape dan fokus diuji. Nol fetch dan nol pemanggilan simulator selama tes komponen.
- node_modules/.bin/eslint.cmd pada tiga file TSX tersebut (exit 0).
- npm run typecheck (exit 1), sembilan TS2345 di src/__tests__/lib/leave-workdays.test.ts di luar unit ini.
- Belum diuji di browser nyata, termasuk sticky dan layar kecil. Perbandingan network, penyimpanan, query, Neon CU dan Fluid CPU belum diukur. Tidak ada operasi DB atau deployment.
