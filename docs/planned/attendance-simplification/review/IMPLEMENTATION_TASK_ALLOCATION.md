> **Rekam review historis.** Keputusan dan alokasi yang berlaku ada di [Decision Log](../DECISION_LOG.md), [matriks resolusi](../REVIEW_RESOLUTION_MATRIX.md) dan [Implementation Tasks](../IMPLEMENTATION_TASKS.md).

# Implementation Task Allocation

Agent tersedia: **Codex** (Technical Lead, Architecture, Database, Integration, Final Review), **DeepSeek** (Backend, Business Logic, Automated Testing), **Claude** (Frontend, UI/UX). Gemini tidak tersedia. Alokasi ini menggantikan bagian "Gemini mengambil satu unit" di [IMPLEMENTATION_PLAN](../IMPLEMENTATION_PLAN.md).

Unit hanya dibuka setelah gate pada [CLAUDE_INDEPENDENT_REVIEW §7](CLAUDE_INDEPENDENT_REVIEW.md#7-kesimpulan-conditional-go) terpenuhi dan pemilik menyetujui unit tersebut.

## 1. File ownership

Satu path hanya punya satu pemilik tulis. Agent lain boleh membaca. Perubahan di luar kepemilikan diajukan ke pemilik path melalui handoff.

| Path | Pemilik | Catatan |
| --- | --- | --- |
| `drizzle/migrations/**`, `drizzle/meta/**` | Codex | DDL, ledger, idempotensi |
| `src/server/db/schema.ts` | Codex | DeepSeek mengajukan perubahan kolom via handoff |
| `scripts/**` (seed, inventaris, migrasi data) | Codex | |
| `docs/planned/attendance-simplification/**` (kecuali `review/`) | Codex | Tracker, decision log |
| `docs/planned/attendance-simplification/review/**` | Claude | Dokumen review ini |
| `src/server/actions/cuti.ts` (resolusi konflik merge T-00 saja) | Codex | Setelah T-00 kembali ke pemilik modul existing |
| `src/server/actions/absensi.ts`, `absensi-clock.ts`, `attendance-management.ts`, `attendance-correction.ts` | DeepSeek | |
| `src/server/lib/attendance-*.ts`, `src/server/lib/absensi-utils.ts` | DeepSeek | |
| `src/server/lib/notifications.ts`, `push-delivery.ts`, `web-push.ts` | DeepSeek | Perubahan minimal: kirim inline, query idle |
| `src/app/api/cron/**`, `src/app/api/geocode/**` (baru), `src/app/api/absensi/**` | DeepSeek | |
| `src/lib/rbac/capabilities.ts` | DeepSeek | Hanya perubahan T-SEC-01, review Codex wajib |
| `src/types/attendance.ts` (baru, kontrak DTO server↔UI) | DeepSeek | Claude membaca. Perubahan kontrak lewat handoff. |
| `src/__tests__/server/**` | DeepSeek | |
| `src/components/absensi/**` | Claude | |
| `src/app/(dashboard)/absensi/**` (page, layout, loading) | Claude | Page hanya memanggil aksi server yang sudah ada |
| `src/lib/attendance-status.ts` (baru, peta label/tone) | Claude | |
| `src/components/layout/navigation.ts` (label breadcrumb absensi saja) | Claude | |
| `src/__tests__/components/absensi/**` (baru) | Claude | |
| `public/sw.js` | Tidak diubah | Bila perlu, Codex |

## 2. Unit kerja

### Fase A — Fondasi (sebelum fitur)

| ID | Agent | Isi | Dependensi | Bukti serah |
| --- | --- | --- | --- | --- |
| T-00 | Codex | Integrasi `origin/main` ke branch kerja. Resolusi `cuti.ts` (AF-13). Update DECISION_LOG (tutup SS-04/05/07 sesuai PO, buka OD-01–OD-10), koreksi dokumen (AF-22). | — | SHA, `merge-tree` bersih, lint/typecheck/Vitest exit 0, test label tahap 1 |
| T-01 | Codex + Operator | Runbook migrasi production 0084–0089 (G-02). Inventaris read-only production: ledger, roles `absensi:sync`, `absensi_config`, roster, shift lintas hari, snapshot tanpa absensi. | T-00 | Runbook disetujui PO, hasil inventaris (tanpa data pribadi) |
| T-SEC-01 | DeepSeek | AF-06 scope `listAbsensiKaryawan`/`/api/absensi`. AF-07 aksi lokasi/config legacy hanya `absensi:manage`. | T-00 | Test RBAC nyata staff/report_all/manage |
| T-SEC-02 | Codex | Migrasi data role: cabut `absensi:sync` dari staff default (setelah inventaris T-01 dan persetujuan PO) | T-01, T-SEC-01 | Ledger + verifikasi |
| T-02 | Codex | DDL expand E2: `attendance_schedule_overrides`, `attendance_clock_sides`, `final_ends_at`, `archived_at` lokasi, index `event_id` bila projection bertahan, opsional EXCLUDE membership (AF-16). | T-00, OD-01–OD-04 dijawab | SQL + checksum, dry-run Development |

### Fase B — Backend inti

| ID | Agent | Isi | Dependensi | Bukti serah |
| --- | --- | --- | --- | --- |
| T-03 | DeepSeek | Satu resolver batch + Schedule Override di urutan resolusi (AF-15). Golden parity resolver lama vs baru. | T-02 | Golden test ≥13 pegawai × 60 hari, 100% match di luar kasus override |
| T-04 | DeepSeek | Snapshot dua bagian, guard PO-03 (sekarang/besok/tanggal), `final_ends_at` saat clock-out, hapus pembuatan snapshot oleh reminder (AF-02). Clock di luar jadwal (AF-03). | T-03 | Skenario AF-02/AF-03 + test Postgres nyata untuk race edit vs clock |
| T-05 | DeepSeek | Clock per sisi + validasi lokasi (AF-04, AF-17) + dual-write legacy + saran Penugasan (server). DTO di `src/types/attendance.ts`. | T-04 | Matriks mode × status GPS, rekap raw tidak berubah |
| T-06 | DeepSeek | Aksi admin baru: Shift (simpan = versi baru), Grup (simpan = versi published), Membership pindah, Override CRUD + hari pengganti, Location Pool soft archive (AF-11). Preview dampak sebagai aksi read-only. | T-03, T-04 | Test aksi + audit log |
| T-07 | DeepSeek | Koreksi: AF-09, AF-10, AF-20. | T-00 | Test reject stale, approver null, reassign oleh pemohon |
| T-08 | DeepSeek | Proxy geocode `/api/geocode/search` (Geoapify), rate limit, timeout, tanpa PII (AF-18). | G-07 | Test proxy dengan mock provider, key tidak di bundle |

### Fase C — Reminder dan infrastruktur

| ID | Agent | Isi | Dependensi | Bukti serah |
| --- | --- | --- | --- | --- |
| T-09 | Codex + Operator | Spike scheduler: Hostinger cron dan cron-job.org memanggil endpoint dummy bearer selama 3 hari kerja, catat jitter dan tick hilang (G-05). | — (paralel) | Log tick, keputusan OD-06 |
| T-10 | DeepSeek | Evaluator on-demand + route `attendance-tick` + offset −15 (AF-05) + jendela + mode shadow + flag emitter per cohort. Kirim push inline. Optimasi idle push worker. | T-03, T-04 | Test tahap, overnight, expiry, ON CONFLICT, tick paralel, missed tick, perubahan jadwal |
| T-11 | Codex | Review shadow parity 5 hari kerja + 1 akhir pekan (G-06). Keputusan cutover per cohort. | T-09, T-10 | Laporan selisih, metrik CU/invocation |

### Fase D — Frontend (Claude)

Semua unit UI mengikuti [UI_UX_SPECIFICATION](UI_UX_SPECIFICATION.md) dan checklist U-01–U-14.

| ID | Agent | Isi | Dependensi | Bukti serah |
| --- | --- | --- | --- | --- |
| T-UI-01 | Claude | Fondasi: `attendance-status.ts`, komponen state (loading/empty/error) absensi, perbaikan dark mode modul, label breadcrumb, tabs `/absensi`. | T-00 | Screenshot 320/375/1280 terang+gelap |
| T-UI-02 | Claude | Clock In/Out (§3.1). | T-05 | Uji perangkat Android + iOS PWA, izin lokasi ditolak/diizinkan |
| T-UI-03 | Claude | Jadwal Saya + Riwayat (§3.2–3.3). | T-03, T-UI-01 | |
| T-UI-04 | Claude | Koreksi + Persetujuan (§3.4, §3.9). | T-07 | Keyboard-only, error inline |
| T-UI-05 | Claude | Kelola: Shift Pool + Attendance Group (§3.5–3.6), pecah `AttendanceManagement.tsx`. | T-06 | Preview dampak, konfirmasi |
| T-UI-06 | Claude | Location Pool (§3.7), pensiunkan `AbsensiConfigDialog` dari UI. | T-06, T-08 (pencarian opsional; editor dapat rilis tanpa pencarian) | Fallback manual saat provider gagal |
| T-UI-07 | Claude | Schedule Override (§3.8). | T-06 | |
| T-UI-08 | Claude | Rekap Absensi (§3.10). | T-05, T-SEC-01 | Koordinat tidak tampil di daftar/ekspor |

### Fase E — Cutover dan cleanup

| ID | Agent | Isi | Dependensi |
| --- | --- | --- | --- |
| T-12 | Codex | Migrasi data roster → override, seed default BR-01 (AF-14), backfill sisi clock. Golden parity. | T-03, T-05, T-01 |
| T-13 | Codex | Cutover flag per cohort (clock sisi, evaluator, UI baru). Owner sign-off per lingkungan. | T-11, T-12, semua T-UI |
| T-14 | DeepSeek | Cleanup kode X1: projection, dirty marks, roster actions, aksi lokasi legacy. | T-13 + satu siklus pilot |
| T-15 | Codex | Usulan drop fisik X2 dengan persetujuan terpisah. | T-14 + masa replay/retensi |

## 3. Urutan dan paralelisme

```
T-00 ─┬─ T-01 ── T-SEC-02
      ├─ T-SEC-01
      ├─ T-07 ──────────────────────── T-UI-04
      ├─ T-UI-01
      └─ T-02 ── T-03 ─┬─ T-04 ── T-05 ─┬─ T-UI-02
                       │                └─ T-UI-08
                       ├─ T-06 ─┬─ T-UI-05
                       │        ├─ T-UI-06
                       │        └─ T-UI-07
                       └─ T-10 ── T-11 ─┐
T-09 (paralel sejak awal) ──────────────┤
                         T-12 ──────────┴─ T-13 ── T-14 ── T-15
```

DeepSeek dan Claude bekerja paralel setelah kontrak DTO di `src/types/attendance.ts` disepakati per unit. Claude dapat membangun UI dengan data fixture sambil menunggu aksi server, tanpa menyentuh file server.

## 4. Protokol handoff

Setiap unit diserahkan ke Codex dengan:

1. ID unit dan keputusan yang berlaku (PO-xx, OD-xx, AF-xx).
2. Base SHA dan commit/diff.
3. Daftar file berubah (harus di dalam kepemilikan).
4. Command test + exit code: `npm run lint`, `npx tsc --noEmit`, `npm test` (DATABASE_URL loopback), test Postgres nyata bila relevan.
5. Bukti UI (screenshot per breakpoint/tema) atau DB (hasil query verifikasi tanpa data pribadi).
6. Gap dan risiko tersisa, temuan di luar scope sebagai catatan terpisah.
7. Entri di [PROGRESS](../PROGRESS.md).

Build dijalankan pada Node yang memenuhi `engines` (`^22.13.0` atau `>=24`). Node v22.12.0 lokal tidak memenuhi syarat.

## 5. Estimasi ukuran (relatif)

| Ukuran | Unit |
| --- | --- |
| Kecil | T-SEC-01, T-SEC-02, T-07, T-08, T-UI-01 |
| Sedang | T-00, T-01, T-02, T-05, T-06, T-09, T-12, T-UI-02, T-UI-03, T-UI-04, T-UI-06, T-UI-07, T-UI-08 |
| Besar | T-03, T-04, T-10, T-UI-05 |
