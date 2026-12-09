# ARKA — Rencana Notifikasi dan Absensi

Fase 0 selesai dan rencananya disetujui pemilik ARKA. Implementasi oleh Gemini dimulai dari Fase 1 sesuai dependensi dan batas yang tercatat di tracker. Baseline `8dc509bbdfeb4e46ae23ee165f6acac7895d7e85` pada branch `feature/attendance-notification`, diaudit 9 Desember 2026 (WIB).

Pemilik ARKA mengonfirmasi absensi beroperasi mandiri setelah integrasi DingTalk dihentikan. Runbook dan elemen schema DingTalk dicatat sebagai referensi historis. Pembacaan historis yang masih tersedia dipertahankan untuk kompatibilitas rekap raw berotorisasi.

| Dokumen | Isi |
| --- | --- |
| [Source Code Audit Report](AUDIT.md) | Temuan dengan bukti kode, batas verifikasi, dan baseline lint, typecheck, serta Vitest |
| [Technical Architecture Design](ARCHITECTURE.md) | Kontrak notifikasi, perangkat, jadwal, koreksi, dan reminder |
| [Database Migration Plan](DATA_MIGRATION.md) | Histori Drizzle, desain data, baseline Neon, expand, backfill, dan rollback |
| [Detailed Implementation Plan](IMPLEMENTATION.md) | Urutan fase, daftar file, dependensi, risiko, expected behavior, dan acceptance criteria |
| [UI/UX Implementation Guidelines](UI_UX.md) | Standar ARKA dan spesifikasi layar berdasarkan komponen existing |
| [Testing and Regression Checklist](TESTING.md) | Kasus uji, matriks browser dan RBAC, dan bukti review |
| [Implementation Progress Tracker](PROGRESS.md) | Status, keputusan untuk persetujuan, risiko, dan format handoff |
| [AGENTS](../../../AGENTS.md) dan [GEMINI](../../../GEMINI.md) | Peran Codex dan Gemini serta konteks untuk workspace IDE |

## Urutan kerja yang diusulkan

1. Fase 1 membangun jalur Global Notification dan Web Push sambil mempertahankan kanal existing.
2. Fase 2 membangun Attendance Management, resolver jadwal, dan rekap efektif dari absensi lokal.
3. Fase 3 membangun Attendance Correction agar jam efektif dan audit siap dipakai oleh reminder.
4. Fase 4 menjalankan Attendance Reminder berdasarkan jadwal, data absensi efektif, dan cuti/izin yang telah disetujui.
5. Fase 5 menguji lintas modul dan menyiapkan rollout bertahap, diawali staging dan pilot setelah otorisasi yang relevan.

Gunakan status keputusan di tracker saat menentukan cakupan kerja Gemini. Baca [SYSTEM.md](../../../SYSTEM.md) untuk konvensi umum dan dokumen historis yang dicatat di laporan audit untuk konteks. Perilaku existing yang dicantumkan berangkat dari source pada baseline audit. Kontrak untuk fase selanjutnya berstatus usulan sampai disetujui.
