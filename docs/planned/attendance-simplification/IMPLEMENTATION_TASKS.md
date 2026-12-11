# Alokasi implementasi

Semua unit menunggu pembukaan tahap. File ownership berlaku dalam unit aktif. Untuk file yang dipakai lintas fase, owner berpindah lewat handoff setelah review unit sebelumnya. Codex mereview diff, kontrak, test dan integrasi. Claude mereview temuan security/UI secara independen.

| ID | Scope dan ownership | Agent / reviewer | Dependensi, acceptance dan test | Stop condition |
| --- | --- | --- | --- | --- |
| A1 | Integrasi main dan regression, cuti.ts, saldoCuti.ts, schema serta konflik terkait | Codex / Claude | Approval A. Pertahankan locked step-2 dan emit atomik. lint, typecheck, Vitest, build dan uji Cuti/honorarium/tukar jadwal. | Konflik semantik unresolved atau scope berubah. |
| A2 | AF-06/07, auth.ts, absensi.ts, absensi-clock.ts guard, API absensi, RBAC dan test security | Codex / Claude | A1. Scope query, sanitasi, explicit manage. Negative matrix dan regression dashboard/API. | Grant/consumer live belum dipetakan untuk rollout atau leak tersisa. |
| B1 | Inventory, expand dan rollback. drizzle/migrations, schema.ts serta fixture DB | Codex / Claude | A. Ledger/hash/legal target, Postgres stage dan replay, recovery rehearsal. | Drift, akses atau prasyarat production belum disetujui. |
| C1 | Resolver, overrides, defaults, Smart Validation. attendance-schedule, management, eligibility dan seed | DeepSeek / Codex | B contract. Golden parity, 13×60 hari, race lock mutual dengan clock dan snapshot split. | Precedence belum tunggal atau race gagal. |
| C2 | Clock per sisi dan Penugasan. absensi-clock, absensi, attendance-effective, adapter penugasan | DeepSeek / Codex | C1. GPS, mode, off-day, closure, raw parity dan Postgres race. | Model data atau retensi belum diputus untuk implementasi. |
| C3 | Koreksi. attendance-correction action/lib/validator/test | DeepSeek / Codex | C2. Pending tanpa approver, reject stale, rollout submit dan approval concurrency. | Self-approval atau kontribusi overlay ganda. |
| D1 | Spike Hostinger/free, compliance dan after(). Route cron dan push worker milik Codex saat spike | Codex / Claude | Kontrak C, akun staging disetujui. Benchmark failure, jitter, coverage, CU dan pengiriman global. | Policy, cadence, recovery belum terbukti. |
| D2 | On-demand/shadow. attendance-reminders, reminder-plan, route attendance-reminders setelah D1 | DeepSeek / Codex | D1 dan C3. Shadow, dedup lintas cutover, expiry, partial leave dan queued changes. | Ada missed/duplicate tak terjelaskan. |
| E1 | Halaman/components absensi dan navigasi, adaptive header melalui kontrak layout existing | Claude / Codex | DTO dari A/C/D beku. Mobile/desk/dark/PWA, preview dan akses, autocomplete/reverse UI. Backend geocode hanya oleh Codex pada adapter/route terpisah setelah review provider. | DTO berubah, provider belum disetujui atau akses detail gagal. |
| F1 | Runbook release, integrasi lintas modul, pilot dan observabilitas | Codex / Claude | A–E dan persetujuan operator. Automated, Postgres, physical PWA, security dan rollback siap. | Smoke, privacy, schema atau reliability gagal. |

## Maintenance terpisah

Kedua unit **belum mendapat persetujuan eksekusi**. Agent dan reviewer ditetapkan saat dibuka.

| ID | Scope | Acceptance dan test | Stop condition |
| --- | --- | --- | --- |
| M1 | Cuti Cross-Year Configuration Fix (R-01, R-04). Opsi approver mengikuti tahun tanggal mulai. | Locked approver override, tahap 1 = tahap 2, fallback, label dan event key, rollback emit saat submit, lintas tahun. | Perubahan perilaku persetujuan di luar pemilihan konfigurasi tahun. |
| M2 | Honorarium Access Hardening (R-02, R-03). Guard export, UI, Excel, PDF dan audit server. | Matriks view-only, export-only, View + Export dan ujian-only sesuai [Decision Log](DECISION_LOG.md). Inventaris pengguna yang saat ini export lewat view saja. | Perlakuan role terdampak belum diputuskan. |
