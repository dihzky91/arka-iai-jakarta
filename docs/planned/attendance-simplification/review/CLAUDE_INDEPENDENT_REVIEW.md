> **Rekam review historis.** Keputusan dan alokasi yang berlaku ada di [Decision Log](../DECISION_LOG.md), [matriks resolusi](../REVIEW_RESOLUTION_MATRIX.md) dan [Implementation Tasks](../IMPLEMENTATION_TASKS.md).

# Independent Review — Smart Attendance Simplification

**Reviewer:** Claude (Independent Architecture Review, Frontend, UI/UX)
**Tanggal:** 11 Desember 2026 WIB
**Status:** Selesai. Review dan dokumentasi saja. Tidak ada perubahan application code, schema, migrasi, merge, rebase atau deployment.
**Kesimpulan:** **CONDITIONAL GO** (lihat bagian 7).

Dokumen pendamping:

| Dokumen | Isi |
| --- | --- |
| [ARCHITECTURE_FINDINGS](ARCHITECTURE_FINDINGS.md) | 22 temuan AF-01 s.d. AF-22 dengan bukti source, dampak, resolusi, trade-off dan acceptance criteria |
| [SIMPLIFICATION_RECOMMENDATIONS](SIMPLIFICATION_RECOMMENDATIONS.md) | Arsitektur target yang direvisi: jadwal, clock per sisi, reminder, scheduler, lokasi, Penugasan, koreksi, migrasi |
| [UI_UX_SPECIFICATION](UI_UX_SPECIFICATION.md) | Spesifikasi 10 layar, pola bersama, state, aksesibilitas, mobile/PWA |
| [RISK_REGISTER](RISK_REGISTER.md) | Risiko R-01 s.d. R-20 dengan likelihood, impact, mitigasi, owner |
| [IMPLEMENTATION_TASK_ALLOCATION](IMPLEMENTATION_TASK_ALLOCATION.md) | Unit kerja untuk Codex, DeepSeek dan Claude dengan file ownership tanpa overlap |

## 1. Baseline yang diverifikasi

| Ref | SHA | Catatan |
| --- | --- | --- |
| `refactor/attendance-simplification` (HEAD) | `dd39c63` | = `feature/attendance-notification` + 1 commit dokumen. Status awal bersih. |
| `feature/attendance-notification` | `4ed33ec` | Checkpoint Fase 4.3. |
| `main` lokal | `0b69920` | Tertinggal 1 commit dari origin. |
| `origin/main` | `91ab621` | Merge base `8dc509b`. origin/main 4 commit eksklusif, HEAD 5 commit eksklusif. |

Diff merge base → HEAD: 153 file, +37.331/−2.789. `git merge-tree --write-tree origin/main HEAD` (read-only) menghasilkan **satu** konflik tekstual: `src/server/actions/cuti.ts`. `saldoCuti.ts` dan `schema.ts` merge bersih. Detail di AF-13.

## 2. Metode

1. Membaca seluruh 10 dokumen `docs/planned/attendance-simplification/`, paket historis `attendance-notifications/` (README, ARCHITECTURE, UI_UX, PROGRESS termasuk D-01–D-08 dan temuan F2-REV).
2. Verifikasi source per domain: jadwal/clock/lokasi, reminder/push/cron, koreksi/Penugasan/migrasi/merge, UI/design system. Setiap klaim di dokumen review memakai referensi `file:line`. Klaim berlabel *inferred* tidak dibaca sampai jalur eksekusi penuh.
3. Verifikasi ulang manual untuk temuan berdampak tinggi (offset reminder, kebocoran data absensi, capability `absensi:sync`, blokir reject koreksi) langsung di source, termasuk pembanding `origin/main` untuk membedakan bug baru dan pre-existing.
4. Validasi fakta platform eksternal (Vercel Hobby cron, Neon Free, Hostinger cron, Geoapify, GitHub Actions, Cloudflare Workers) dari dokumentasi publik. Klaim yang belum bisa dikonfirmasi ditandai **perlu verifikasi**.

Tidak ada pengujian runtime, query database, atau eksekusi build pada review ini. Angka resource adalah **estimasi**, bukan pengukuran.

## 3. Ringkasan penilaian terhadap rancangan Codex

Arah besar Codex benar: simplifikasi roster draft/publish, ganti projection reminder dengan evaluator on-demand, pertahankan Global Notification dan Push Queue, pertahankan histori via expand → cutover → cleanup. Rancangan tersebut **belum siap diimplementasikan** karena lima hal:

1. **Selisih requirement yang tidak terdeteksi.** Reminder sebelum masuk diimplementasikan −5 menit dan dikunci oleh test, bukan −15 (PO-07). Dokumen resource Codex sudah memakai jam 08.45 seolah kode sudah −15. ([AF-05](ARCHITECTURE_FINDINGS.md#af-05))
2. **Model freeze existing lebih kaku daripada yang dideskripsikan audit.** Snapshot dibuat bukan hanya saat clock-in, tetapi juga oleh evaluator reminder dan keputusan koreksi, dan setiap edit jadwal wajib minimal besok. PO-03 menuntut perubahan model data snapshot, bukan sekadar melonggarkan guard. ([AF-02](ARCHITECTURE_FINDINGS.md#af-02))
3. **Risiko urutan deployment kritis.** Rewrite producer notifikasi di seluruh modul tidak dilindungi feature flag. Merge ke `main` (satu-satunya branch auto-deploy) sebelum 0084–0089 ada di production akan mematahkan alur Cuti, Chat, Persuratan, Honorarium dan lainnya. ([AF-01](ARCHITECTURE_FINDINGS.md#af-01))
4. **Celah RBAC pre-existing yang langsung bertentangan dengan PO-08.** Setiap pemegang `absensi:view` (termasuk role staff) dapat membaca data absensi pegawai lain, dan role staff default memegang `absensi:sync` yang mengizinkan perubahan geofence legacy. ([AF-06](ARCHITECTURE_FINDINGS.md#af-06), [AF-07](ARCHITECTURE_FINDINGS.md#af-07))
5. **Penghematan infrastruktur bergantung pada cadence, bukan arsitektur reminder.** Evaluator on-demand justru menambah query per tick idle (≈15 vs ≈5). Penghematan Neon CU datang dari membatasi jendela wake-up, termasuk worker push global yang dirancang per menit. ([AF-12](ARCHITECTURE_FINDINGS.md#af-12))

## 4. Klasifikasi rekomendasi Codex

Sumber: [TECHNICAL_IMPACT_ASSESSMENT](../TECHNICAL_IMPACT_ASSESSMENT.md), [PROPOSED_ARCHITECTURE](../PROPOSED_ARCHITECTURE.md), [DATABASE_IMPACT](../DATABASE_IMPACT.md), [RESOURCE_OPTIMIZATION](../RESOURCE_OPTIMIZATION.md), [IMPLEMENTATION_PLAN](../IMPLEMENTATION_PLAN.md).

| # | Rekomendasi Codex | Klasifikasi | Alasan / revisi | Ref |
| --- | --- | --- | --- | --- |
| C-01 | Schema 0084–0089 KEEP | ACCEPT WITH REVISION | Pertahankan. Tambah guard idempotensi `CREATE TYPE` 0086 untuk replay lingkungan baru dan jadikan migrasi production gate sebelum merge ke main. | AF-01, AF-13 |
| C-02 | Shift/grup/membership SIMPLIFY | ACCEPT WITH REVISION | Simpan versi secara teknis tetapi hilangkan state draft dari UI: "Simpan perubahan" langsung membuat versi published dengan tanggal efektif. Tambah constraint DB untuk satu grup aktif. | AF-02, AF-16 |
| C-03 | Roster draft/publish REMOVE | ACCEPT | Ganti dengan Schedule Override per pegawai/tanggal. Inventaris roster published di Development sebelum mapping. Flexible Roster tidak dibangun ulang. | AF-15 |
| C-04 | Resolver & snapshot SIMPLIFY | ACCEPT WITH REVISION | Pisahkan fakta masuk (immutable) dari ekspektasi pulang (live sampai clock-out). Hapus pembuatan snapshot oleh evaluator reminder. Satukan resolver single dan batch. | AF-02, AF-15 |
| C-05 | Clock SIMPLIFY, mode per sisi | ACCEPT WITH REVISION | Gunakan tabel sisi clock aditif, bukan menambah banyak kolom ke `absensi_karyawan`. Izinkan clock di luar jadwal (PO-01). | AF-03, AF-04 |
| C-06 | Koreksi SIMPLIFY | ACCEPT WITH REVISION | Perbaiki blokir reject (`STALE_BASE`), approver=pemohon, guard reassign. | AF-09, AF-10 |
| C-07 | Reminder projection REPLACE dengan on-demand | ACCEPT WITH REVISION | Unique event key existing cukup sebagai satu-satunya state dedup. Revisi: tanpa mekanisme "geser waktu/expiry delivery", tanpa pembuatan snapshot, kirim push inline setelah emit, cadence berjendela. | AF-08, AF-12 |
| C-08 | Dirty date / horizon REMOVE | ACCEPT | 13 call site invalidasi dan dua bug reaktivasi hilang bersama komponen ini. Lakukan setelah evaluator lolos shadow parity. | AF-08 |
| C-09 | Attendance-specific job queue REMOVE (S5) | ACCEPT, drop fisik DEFER | Hentikan writer saat cutover. Drop tabel 0088 setelah masa replay/audit dan persetujuan terpisah. | AF-08 |
| C-10 | Global Notification & Push Queue KEEP | ACCEPT | Engine, preferences, binding, fencing dan guard pra-kirim sudah solid. | — |
| C-11 | Penugasan KEEP + adapter lookup | ACCEPT WITH REVISION | Penugasan memakai satu tanggal dan jam teks `HH:mm`, bukan rentang. Referensi nullable `ON DELETE SET NULL`, tanpa gating status. | AF-04 |
| C-12 | Cuti & Kalender KEEP | ACCEPT | Reuse sumber resmi. Konflik merge `cuti.ts` diselesaikan dengan label `rule.effectiveLabelTahap1`. | AF-13 |
| C-13 | Location Pool SIMPLIFY | ACCEPT WITH REVISION | Satu permukaan admin. Pensiunkan `AbsensiConfigDialog` dan aksi lokasi legacy. Soft-archive, bukan hard delete. | AF-11 |
| C-14 | Finalisasi provider geocode DEFER | ACCEPT WITH REVISION | Geoapify via proxy server hanya untuk pencarian admin. Reverse geocoding koordinat pegawai ditunda sampai PO-08 final. | AF-18 |
| C-15 | RBAC/audit KEEP | ACCEPT WITH REVISION | Tutup AF-06 dan AF-07 sebagai prasyarat. | AF-06, AF-07 |
| C-16 | PWA KEEP | ACCEPT | — | — |
| C-17 | Scheduler absensi REPLACE | ACCEPT WITH REVISION | Scheduler eksternal berjendela. Hostinger dan cron-job.org kandidat, keduanya wajib spike verifikasi. | AF-12 |
| C-18 | Desktop/mobile SIMPLIFY | ACCEPT WITH REVISION | Mengikuti [UI_UX_SPECIFICATION](UI_UX_SPECIFICATION.md). | AF-21 |
| C-19 | Tolak edit kontradiktif (akhir kerja < jam masuk aktual, shift overlap) | ACCEPT WITH REVISION | Overlap: tolak. Akhir < masuk aktual: kebijakan belum diputuskan PO, lihat OD-02. | AF-02 |
| C-20 | Multi-lokasi: jarak minimum, tie-break ID stabil | ACCEPT | — | — |
| C-21 | Hari pengganti = pasangan off/work satu transaksi | ACCEPT | — | — |
| C-22 | Shift bersama: preview dampak + jumlah pegawai sebelum simpan | ACCEPT | — | — |
| C-23 | Reverse lookup koordinat pegawai sesudah commit | DEFER | PO-08 menyatakan provider/retensi belum disetujui. Simpan koordinat saja. Label tampil dari lokasi kantor yang cocok. | AF-18 |
| C-24 | Evaluator: tahan/geser waktu & expiry delivery yang sudah antre bila jadwal bergeser | REJECT | Kompleksitas tidak sebanding untuk 13 pegawai. Guard pra-kirim sudah memvalidasi ulang. Bila tidak eligible, suppress. Event terminal tidak diulang. | AF-12 |
| C-25 | Scheduler adaptif per due | DEFER | Setuju dengan Codex. | — |
| C-26 | Pilot shadow tanpa emit, satu emitter per cohort | ACCEPT | Durasi diusulkan minimal 5 hari kerja + 1 akhir pekan. | — |
| C-27 | Pembagian kerja Gemini → Codex | REJECT | Gemini tidak tersedia. Diganti alokasi Codex/DeepSeek/Claude. | — |
| C-28 | Cleanup fisik dengan persetujuan terpisah | ACCEPT | — | — |
| C-29 | Estimasi CU (180 / 67,5 / 7,5 CU-jam) | ACCEPT WITH REVISION | Metodologi wajar sebagai estimasi. Tambahkan worker push global dan overlap dengan trafik jam kerja, yang membuat biaya marginal tick di jam kerja mendekati nol. | AF-12 |

Ringkasan dari 29 rekomendasi: 11 ACCEPT, 14 ACCEPT WITH REVISION, 2 REJECT, 2 DEFER. C-09 dihitung ACCEPT, dengan drop fisik tabelnya DEFER.

## 5. Keputusan Product Owner yang sudah disetujui (11 Desember 2026)

Keputusan berikut **tidak diubah** oleh review ini. Kolom kanan menunjukkan dampaknya pada kode existing.

| PO | Keputusan | Status kode existing | Ref |
| --- | --- | --- | --- |
| PO-01 | Absensi di luar hari kerja tanpa approval, ditandai di luar jadwal | **Bertentangan.** Jalur managed menolak clock pada hari off/libur/roster kosong. Ini menggantikan butir D-05 lama "managed cohort hanya clock pada hari terjadwal". | AF-03 |
| PO-02 | Libur via Schedule Override, cuti approved tidak dibatalkan | Belum ada override individu. Cuti tidak tersentuh perubahan jadwal (sesuai). | AF-15 |
| PO-03 | Perubahan jadwal sekarang/besok/tanggal tertentu, pulang sesi terbuka dapat berubah | **Bertentangan.** Guard minimal besok dan snapshot membekukan jam pulang. | AF-02 |
| PO-04 | WFO wajib GPS valid + radius. WFH/DL tetap bisa dicatat dengan keterangan wajib dan penanda lokasi tidak terverifikasi | Sebagian. Geofence server ada. Mode per hari, akurasi tidak disimpan, tidak ada penanda verifikasi. | AF-04 |
| PO-05 | Koreksi maks 30 hari, single-level, audit, larangan self-approval | Sebagian besar sesuai. Bug reject dan kasus approver=pemohon. | AF-09, AF-10 |
| PO-06 | Admin mengganti approver pending, dengan audit | Sesuai. Perlu guard pelaku≠pemohon dan notifikasi approver lama. | AF-10 |
| PO-07 | Reminder −15/+30 masuk, +5/+30 pulang, expiry, satu event per tahap | **Bertentangan pada offset pre-in (−5).** Expiry dan dedup sesuai. | AF-05 |
| PO-08 | GPS hanya saat absensi, akses koordinat dibatasi | Pengambilan GPS sesuai. Akses data absensi lintas pegawai bocor. | AF-06 |

## 6. Keputusan yang masih terbuka

Dipisahkan dari keputusan PO. Usulan reviewer ditandai sebagai rekomendasi, bukan keputusan.

| ID | Pertanyaan | Pemilik keputusan | Rekomendasi reviewer |
| --- | --- | --- | --- |
| OD-01 | Batas akurasi GPS untuk WFO (meter) | PO + Codex | Tolak WFO jika `accuracy > max(radius, 100 m)`. Simpan akurasi di semua mode. |
| OD-02 | Edit jadwal membuat jam pulang ≤ jam masuk aktual sesi terbuka | PO | Terima edit. Sesi tetap dapat ditutup. Tandai pulang sebagai "setelah jadwal" dan audit. |
| OD-03 | Siapa approver koreksi bila approver grup adalah pemohon | PO | Pengajuan tetap dibuat dengan status "menunggu penetapan approver", lalu admin memakai reassign (PO-06). |
| OD-04 | Status absensi di luar jadwal di rekap (hadir? dihitung hari kerja?) | PO/HR | Tampil sebagai "Hadir di luar jadwal", tidak mengubah hitungan hari kerja dan tidak memberi hak lembur (sesuai PO-01). |
| OD-05 | Provider geocoding final, retensi koordinat, presisi yang disimpan | PO + Codex (PO-08) | Geoapify untuk pencarian admin setelah verifikasi terms. Retensi koordinat mentah 12 bulan, lalu dikosongkan. Reverse geocoding pegawai ditunda. |
| OD-06 | Scheduler dan cadence | PO + operator | Spike Hostinger cron (paket Premium ke atas) dan cron-job.org. Target tick ≤ 5 menit di dalam jendela reminder. |
| OD-07 | Kelayakan plan Vercel Hobby untuk organisasi | PO | Konfirmasi ketentuan non-komersial. Bukan blocker teknis, tetapi risiko kepatuhan. |
| OD-08 | Cadence worker push global untuk modul lain | Codex | Kirim inline setelah emit (best effort), cron sebagai sapuan. |
| OD-09 | Izin/cuti setengah hari pada reminder (D-07 lama) | PO/HR | Tetap mengikuti logika partial leave existing di eligibility. |
| OD-10 | Hak lihat koordinat: siapa selain pegawai sendiri | PO (PO-08) | Hanya pemegang `absensi:report_all` + `absensi:manage`, per record, tanpa ekspor massal koordinat. |

## 7. Kesimpulan: CONDITIONAL GO

Implementasi boleh dibuka **per unit** setelah syarat berikut. Syarat G-01 s.d. G-04 adalah gate sebelum unit implementasi pertama (S1). Syarat lain adalah gate per unit.

| Gate | Syarat | Blocking untuk |
| --- | --- | --- |
| G-01 | Integrasi `origin/main` ke branch kerja dengan resolusi konflik `cuti.ts` yang benar, lulus lint/typecheck/Vitest | S1 dan seterusnya |
| G-02 | Rencana urutan deploy tertulis: 0084–0089 diterapkan dan diverifikasi di production **sebelum** kode HEAD di-merge ke `main`, atau producer notifikasi diberi fallback/flag | Merge apa pun ke `main` |
| G-03 | PO menjawab OD-01, OD-02, OD-03, OD-04 | Desain detail S1/S2/S3 |
| G-04 | Perbaikan AF-06 dan AF-07 dijadwalkan sebagai unit pertama (keamanan, kecil, independen) | Rilis apa pun yang menyentuh absensi |
| G-05 | Spike scheduler (OD-06) dengan bukti eksekusi nyata | Pilot reminder (S4) |
| G-06 | Shadow parity evaluator vs projection: nol event hilang dan nol duplikat pada periode pilot | Cutover reminder (S5) |
| G-07 | Verifikasi terms Geoapify (OD-05) | Fitur pencarian lokasi |

Status menjadi **NO GO** jika G-02 tidak dapat dipenuhi, karena merge tanpa migrasi production akan mematahkan seluruh modul producer notifikasi.

## 8. Catatan untuk tracker

Review ini tidak mengubah status di [PROGRESS](../PROGRESS.md) maupun keputusan D-01–D-08. Codex diminta mencatat klasifikasi di atas, menutup SS-04/SS-05/SS-07 sesuai PO-01–PO-07, dan membuka OD-01–OD-10 sebagai keputusan baru.
