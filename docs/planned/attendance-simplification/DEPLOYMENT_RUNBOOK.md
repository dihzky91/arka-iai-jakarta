# Runbook deployment setelah otorisasi

| Tahap | Operator dan bukti | Hentikan bila |
| --- | --- | --- |
| Preflight | Codex dan operator identifikasi ref main terbaru, deployment otomatis, target project/branch/database per lingkungan, ledger, hash SQL 0083–0089, schema, enum, index, grants dan restore point. Catat metadata tanpa URL atau secret. | Target ambigu, drift belum dipetakan, perubahan otomatis tidak terkendali. |
| Integrasi | Reconcile Cuti/Saldo, schema dan producer di branch kerja. Uji lint/typecheck/Vitest/build pada Node sesuai engines. | Kontrak Cuti locked step-2, retry dan transaksi producer belum lulus. |
| Staging expand | Terapkan SQL aditif terurut lewat runner yang disetujui setelah cek ledger. Uji smoke kode lama dan kode target, transaksi Postgres, replay, EF/legacy dan uji perangkat. | Backup/restore gagal, ledger mismatch, locking atau regresi. |
| Production expand | Setelah approval terpisah, verifikasi 0083 sebagai Cuti. Terapkan/verifikasi 0084–0089 dan expand tambahan yang dibutuhkan kode sebelum jalur deploy target dibuka. Pisahkan commit enum dari penggunaan value. | Schema/ledger belum cocok atau runbook tidak disetujui. |
| Release code | Dengan flag target off, verifikasi old/new reads dan Cuti submit/approve/cancel, Chat, Pengumuman, Disposisi, Project, Honorarium, raw/effective serta preferensi. | Error relation/column/enum, producer rollback, queue stuck atau RBAC gagal. |
| Pilot | Pilot berizin, satu emitter per cohort, cek clock, expiry, CU, worker recovery, alert owner dan UI real device. | Missed unexplained, duplicate, data location exposure atau SLO gagal. |
| Cutover | Rekonsiliasi pending jobs/events, matikan writer lama cohort secara atomik, monitor backlog dan error. | Dual emitter aktif atau rekonsiliasi belum lengkap. |
| Cleanup | Pisahkan review fisik dari release. Perlukan persetujuan dan bukti retensi, backup dan rollback. | Ada consumer, FK, replay atau histori aktif. |

AF-01 merupakan blocker release. Push rollout membatasi kanal Push, sementara emit global menulis event dalam transaksi bisnis dan mapping Drizzle dapat meminta kolom baru. Karena main dapat auto-deploy, verifikasi schema sebelum merge yang memicu deploy, atau gunakan compatibility release teruji secara terpisah. Jangan menjalankan npm run db:migrate. Untuk 0086 yang memiliki CREATE TYPE tanpa guard, pakai ledger sebagai syarat eksekusi dan verifikasi katalog jika journal drift. Pertahankan checksum file terapan dan siapkan repair aditif bila target parsial.

Rollback pertama mematikan rollout/pemanggil reminder baru, mempertahankan delivery global, mengamankan expiry dan event keys sebelum reaktivasi projection. Revert aplikasi setelah uji kompatibilitas dengan schema expand. Pertahankan schema dan data baru yang tidak dapat direpresentasikan oleh kode lama. Restore DB hanya setelah otorisasi dan analisis kehilangan perubahan lintas modul. Latih rollback di staging sebelum pilot. [Database](DATABASE_IMPACT.md)
