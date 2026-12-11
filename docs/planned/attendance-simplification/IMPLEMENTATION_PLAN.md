# Rencana implementasi setelah persetujuan

| ID | Unit | Dependensi dan keluaran | Gate |
| --- | --- | --- | --- |
| S0 | Review desain dan integrasi main | Pemilik dan Codex menutup keputusan. Checkpoint ulang origin/main, rancangan resolusi konflik Cuti dan validasi kompatibilitas global push. | Persetujuan implementasi dan branch. |
| S1 | Schema expand dan resolver | Inventory dan mapping roster. Tambah override dan metadata yang disetujui, proof snapshot dan lock. | PostgreSQL staging, parity legacy dan rollback. |
| S2 | Admin dan clock smart | Shift/Grup/Lokasi/Override, pilihan mode per sisi, fallback geocode dan penugasan. | Approval lokasi/provider, GPS dan akses. |
| S3 | Koreksi | Uji overlay, sederhanakan UX/state dan jalur penggantian approver. | Kebijakan window dan otoritas disetujui. |
| S4 | Reminder pilot | Evaluator dan delivery guard on-demand, key lama, cadence platform, telemetry dan rollback per cohort. Jalankan shadow tanpa emit terlebih dahulu. Pastikan tiap cohort hanya satu emitter aktif. | Scheduler, SLA dan hasil perbandingan pilot. |
| S5 | Cutover dan cleanup | Hentikan producer projection/roster workflow, pertahankan baca kompatibel. Evaluasi penghapusan fisik dengan bukti inventory dan persetujuan terpisah. | Uji perangkat, DB, regresi global, owner sign-off environment. |

Gemini mengambil satu unit yang dibuka. Codex meninjau kontrak, diff, test, migrasi dan regresi. Setiap handoff mencatat ID keputusan, SHA/diff, files, command dan exit code, bukti UI/DB serta gap. Seed, DDL, deployment dan perubahan scheduler hanya pada target yang disetujui. Jika cutover gagal, hentikan evaluator baru dan pulihkan path lama melalui flag setelah rekonsiliasi event key dan job yang masih valid. [Acceptance](ACCEPTANCE_CRITERIA.md)
