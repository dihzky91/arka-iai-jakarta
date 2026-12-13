# Runbook deployment setelah otorisasi

| Tahap | Operator dan bukti | Hentikan bila |
| --- | --- | --- |
| Preflight | Codex dan operator identifikasi ref main terbaru, deployment otomatis, target project/branch/database per lingkungan, ledger, hash SQL 0083–0093, schema, enum, index, grants dan restore point. Catat metadata tanpa URL atau secret. | Target ambigu, drift belum dipetakan, perubahan otomatis tidak terkendali. |
| Integrasi | Reconcile Cuti/Saldo, schema dan producer di branch kerja. Uji lint/typecheck/Vitest/build pada Node sesuai engines. | Kontrak Cuti locked step-2, retry dan transaksi producer belum lulus. |
| Staging expand | Terapkan SQL aditif terurut lewat runner yang disetujui setelah cek ledger. Uji smoke kode lama dan kode target, transaksi Postgres, replay, EF/legacy dan uji perangkat. | Backup/restore gagal, ledger mismatch, locking atau regresi. |
| Production expand | Setelah approval terpisah, verifikasi 0083 sebagai Cuti. Terapkan/verifikasi 0084–0093 sesuai ledger dan katalog sebelum jalur deploy target dibuka. Pisahkan commit enum dari penggunaan value. | Schema/ledger belum cocok atau runbook tidak disetujui. |
| Release code | Dengan flag target off, verifikasi old/new reads dan Cuti submit/approve/cancel, Chat, Pengumuman, Disposisi, Project, Honorarium, raw/effective serta preferensi. | Error relation/column/enum, producer rollback, queue stuck atau RBAC gagal. |
| Pilot | Pilot berizin, satu emitter per cohort, cek clock, expiry, CU, worker recovery, alert owner dan UI real device. | Missed unexplained, duplicate, data location exposure atau SLO gagal. |
| Cutover | Rekonsiliasi pending jobs/events, matikan writer lama cohort secara atomik, monitor backlog dan error. | Dual emitter aktif atau rekonsiliasi belum lengkap. |
| Cleanup | Pisahkan review fisik dari release. Perlukan persetujuan dan bukti retensi, backup dan rollback. | Ada consumer, FK, replay atau histori aktif. |

AF-01 merupakan blocker release. Push rollout membatasi kanal Push, sementara emit global menulis event dalam transaksi bisnis dan mapping Drizzle dapat meminta kolom baru. Karena main dapat auto-deploy, verifikasi schema sebelum merge yang memicu deploy, atau gunakan compatibility release teruji secara terpisah. Jangan menjalankan npm run db:migrate. Untuk 0086 yang memiliki CREATE TYPE tanpa guard, pakai ledger sebagai syarat eksekusi dan verifikasi katalog jika journal drift. Pertahankan checksum file terapan dan siapkan repair aditif bila target parsial.

Pada preflight, bandingkan definisi katalog target dengan hasil replay SQL 0083–0093 dari baseline terverifikasi. Catat perbedaan nama yang definisinya ekuivalen dan hentikan bila ada selisih definisi yang belum direkonsiliasi. Jalankan query katalog sebelum blok ledger agar pemeriksaan FK Cuti tetap berjalan pada target sebelum 0084. [Prosedur B1](execution/B1_REPORT.md#acuan-katalog-untuk-b-01)

Checklist rilis memerlukan suite `b1-attendance-postgres` dengan `B1_TEST_DATABASE_URL` pada fixture PostgreSQL disposable dan bukti 11 tes lulus, 0 dilewati. Fixture dari `schema.ts` memverifikasi perilaku aplikasi. Validasi CHECK dan indeks dari SQL tetap dilakukan pada replay dan pemeriksaan katalog staging. [Prosedur B1](execution/B1_REPORT.md#5-n-04--tes-postgres-permanen)

Rollback pertama mematikan rollout/pemanggil reminder baru, mempertahankan delivery global, mengamankan expiry dan event keys sebelum reaktivasi projection. Revert aplikasi setelah uji kompatibilitas dengan schema expand. Pertahankan schema dan data baru yang tidak dapat direpresentasikan oleh kode lama. Restore DB hanya setelah otorisasi dan analisis kehilangan perubahan lintas modul. Latih rollback di staging sebelum pilot. [Database](DATABASE_IMPACT.md)

Keputusan B1-D2 menjadwalkan latihan rollback aplikasi dua generasi menjelang rilis. Sebelum merge ke `main`, latihan harus lulus dengan artefak fallback yang mempertahankan AF-06/AF-07. Gate ini juga menahan deployment karena `main` memicu deployment otomatis. Kompatibilitas kode main lama dapat diuji pada fixture isolasi selama persiapan. [Keputusan PO](DECISION_LOG.md#keputusan-product-owner-untuk-b1)

## Keputusan rilis PO

Rilis Smart Attendance memakai `attendance_reminders=off`. Konfirmasi nilai di staging sebelum UAT. Saat perubahan production diotorisasi, verifikasi nilai yang sama dan hentikan hanya job Hostinger untuk `/api/cron/attendance-reminders`. Bila job gabungan, keluarkan hanya panggilan reminder. Pertahankan skema, source, in-app notification, worker `/api/cron/push-deliveries` yang digunakan dan cron deadline `/api/cron`. `ATTENDANCE_REMINDER_MODE` memilih evaluator. Mode `shadow` dapat tetap membaca DB bila dipanggil. Catat waktu dan bukti hPanel serta periksa nol tick dan emit reminder baru pada jendela observasi yang mencakup minimal satu tick sebelumnya. AC-04 autocomplete dan benchmark reminder ditunda.

## Checklist UAT staging untuk PO

Gunakan staf dan admin sintetis pada SHA Preview yang direkam. Catat perangkat/browser, peran, waktu WIB dan hasil tiap butir.

- [ ] HP — clock WFO di dalam geofence, cek penolakan di luar radius/izin ditolak, lalu uji WFH atau Dinas Luar dengan catatan. Verifikasi hasil di rekap.
- [ ] HP — buka Kelola dengan banner instalasi terlihat. Gulir ke **Simpan jadwal**, ketuk tanpa menutup banner, lalu cek konfirmasi dan hasil. Ulangi di desktop.
- [ ] Desktop — isi jadwal dan pengecualian dengan versi shift baru/existing. Pastikan versi historis tetap terbaca. Uji jam akhir baru sama/lebih awal dari clock-in, alasan wajib, preview stale, dan checkout sesi terbuka.
- [ ] HP/desktop — tutup sesi reguler lalu jalankan Penugasan yang disetujui pada tanggal yang sama. Cocokkan dua sesi. Ajukan koreksi, cek anti-self-approval, putuskan dari akun approver dan cocokkan raw dengan efektif.
- [ ] HP/desktop — picu satu notifikasi lintas modul nyata pada fixture. Periksa inbox, penerimaan Web Push pada perangkat uji, tautan dan absennya reminder baru.
- [ ] Desktop — sisakan tab sebelum redeploy. Setelah alias berpindah, kirim aksi dari tab lama dan cocokkan respons dengan record. Bila gagal, muat ulang penuh, baca status dulu, ulangi hanya jika mutasi pertama belum tercatat. Lulus jika hasil terverifikasi tanpa kehilangan atau duplikasi. Catat routing Skew Protection bila tersedia.

## B1 dan B1-D2 sebelum merge

1. Cocokkan fingerprint pooled/direct untuk build dan runtime. Simpan identitas Neon project, branch, database, compute, scope Vercel, integrasi dan cron di kanal operator. Approval RO-PROD berlaku hanya untuk target yang dicatat. Inventaris meliputi ledger hingga 0093, FK Cuti, constraint/index/grant, lock dan volume. Gunakan BEGIN READ ONLY dan ROLLBACK. Catat recovery point dan validasi restore terisolasi terhadap RPO/RTO.
2. Rekam SHA dan ID deployment kandidat serta fallback. Gunakan staging dengan skema expand yang sama dan fixture sintetis. Pada kandidat, buat record reguler, Penugasan, koreksi approved, dan notifikasi lintas modul. Rekam rekap raw/efektif dan audit tanpa data pribadi.
3. Arahkan alias staging ke fallback, cek fingerprint dan mode off, lalu uji login, clock, keutuhan data/overlay, akses self/report-all/detail lokasi dan penolakan mutasi geofence tanpa grant. Verifikasi notifikasi lintas modul. Kembalikan alias ke kandidat dan konfirmasi ulang ledger, mode, dan integritas data. Bukti dua perpindahan alias dan dua SHA wajib dicatat.
4. Saat rollback production berizin, hentikan perluasan rollout, pastikan reminder dan job khusus tetap off, pindahkan trafik hanya ke fallback teruji, lalu smoke ulang. Pertahankan skema expand dan semua data. Jika ada kerusakan data, kendalikan write dan pulihkan salinan terisolasi untuk rekonsiliasi delta. Pengalihan DB atau restore production memerlukan approval terpisah.
