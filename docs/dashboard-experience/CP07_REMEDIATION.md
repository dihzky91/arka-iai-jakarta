# CP-07 — Remediasi QA/UAT sebelum staging
Base remote: 202294ad117b6c4000381272e92a0b7f0b6c0ec6 (laporan Claude; tetap dipertahankan).
## QA-F01
Query lanjutan agenda memprioritaskan awal baru sebelum agenda multi-hari ongoing pada 4 sumber overlap; tie-break ID deterministik. Jika melebihi limit tampilan 10, prioritaskan agenda mulai besok–H+7, isi sisa dengan ongoing, urutkan kembali secara kronologis. Batas query tetap 11 normal / 22 maksimum, cache v5. Unit regresi 45 ongoing + agenda besok/H+2 PASS. Probe PostgreSQL nyata baru telah ditambahkan tetapi belum dijalankan (tidak ada server PostgreSQL lokal pada environment ini).
## QA-F02/F03
Sidebar menggunakan foreground penuh untuk teks; Solarized foreground digelapkan; Midnight primary disesuaikan agar teks putih lebih terbaca. Uji axe dan matrix visual pada staging masih wajib dilakukan oleh QA; tidak mengklaim temuan ditutup penuh.
## QA-F07 / Rekonsiliasi
Angka historis tetap dipertahankan sebagai histori. Angka terbaru CP-07: suite Vitest 886 PASS, 42 skipped, 0 gagal (107 file PASS, 9 skipped); 49/49 focused PASS; ESLint terfokus dan git diff --check PASS. Typecheck menyisakan 9 TS2345 historis di leave-workdays.test.ts, 0 baru. PostgreSQL 12/12 dari laporan Claude adalah hasil historis CP-06, tidak termasuk probe baru. Build Vercel dan UAT aktual terpisah.
## Gate
Production HOLD, tidak merge main. Akses staging dan akun sintetis disiapkan terpisah; jangan menaruh kredensial, token, atau data pribadi dalam Git. QA perlu re-review QA-F01–F04, uji RBAC lintas peran, preferensi, absensi, PWA dan metrik. Offline reload tetap terbuka. AC status historis bukan PASS staging.
