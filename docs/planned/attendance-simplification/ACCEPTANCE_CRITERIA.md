# Kriteria penerimaan

| ID | Bukti yang harus lulus |
| --- | --- |
| AC-01 | Default Weekday/Weekend WIB benar dan shift custom berlaku pada jadwal/grup yang dipilih. Dua lokasi aktif dan satu membership efektif per pegawai, override work/off dan hari pengganti, termasuk boundary dan shift lintas hari. |
| AC-02 | Edit sekarang, besok dan tanggal spesifik pada kasus sebelum masuk, sesi terbuka dan sesi selesai. Timestamp/catatan terlambat masuk immutable terhadap edit jadwal, pulang terbuka menyesuaikan, histori selesai tetap. Race clock dan edit diuji Postgres nyata dengan audit commit. |
| AC-03 | Clock-in WFO dan clock-out Dinas Luar serta kombinasi lain; radius pada batas, lokasi tidak terdaftar, akurasi invalid, GPS ditolak dan provider timeout. Geofence server otoritatif, catatan wajib sesuai mode, metadata per sisi dan hasil clock sukses saat reverse gagal. |
| AC-04 | Pencarian admin/autocomplete, pilih hasil, drag pin, radius, input manual dan atribusi, termasuk respons stale dan limit provider. Permission geolocation, mobile 320/375 px, desktop, mode gelap, keyboard/focus dan loading/error. |
| AC-05 | Saran Lainnya sesuai pegawai, tanggal dan jam, pilihan eksplisit, alternatif ambigu, tanpa referensi dan belum disetujui. Penolakan/pembatalan tidak menghapus clock. Off-day mengikuti keputusan owner. |
| AC-06 | Koreksi lama sesuai window, hanya approver berwenang, self-approval dilarang, reassign audit jika diizinkan, approval paralel menghasilkan satu overlay. Rekap mempertahankan jam original dan provenance. |
| AC-07 | Empat offset WIB, overnight, clock/cuti approved/izin/libur suppress, perubahan jadwal menyesuaikan due, expiry berlaku tepat, event unique saat retry dan overlapping. Simulasi event yang sudah enqueue kemudian jadwal bergeser, serta status berubah sebelum push. Uji out-of-window, missed run, scheduler terhenti dan recovery. |
| AC-08 | Regression produser global Cuti, Chat, Pengumuman, Project, Disposisi, Persuratan, Jadwal dan Honorarium. Preferences, push-only, device revoke, switch akun, expiry/retry/fencing, click setelah login, iOS PWA/Android/desktop. |
| AC-09 | Scope self, report-all, manage dan approval server-side, raw historis linked/unlinked dan data sebelum cutover. Uji saldo dan locked Cuti, tukar jadwal mobile, API/dashboard/rekap. |
| AC-10 | Inventory environment, checksum dan replay/backfill idempotent, FK/index/EXPLAIN, rollback, perbandingan cohort. Ukur CU dan missed/duplicate events terhadap target pilot yang disetujui. |

Jalankan lint, typecheck, suite Vitest existing dan build dengan Node sesuai engines. Bukti Postgres, PWA fisik dan scheduler merupakan gate tersendiri. [Suite dan matriks awal](../attendance-notifications/TESTING.md)
