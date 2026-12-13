# Progress Smart Attendance Simplification

| Unit | Status | Bukti |
| --- | --- | --- |
| Audit baseline | Selesai | 11 Desember 2026, checkpoint 4ed33ec dan origin/main 91ab621. Git status awal bersih. Simulasi read-only three-way menemukan konflik Cuti. [Audit](CURRENT_STATE_AUDIT.md) |
| Rancangan | Siap review pemilik | [Kebutuhan](BUSINESS_REQUIREMENTS.md), [dampak](TECHNICAL_IMPACT_ASSESSMENT.md), [arsitektur](PROPOSED_ARCHITECTURE.md), [database](DATABASE_IMPACT.md), [resource](RESOURCE_OPTIMIZATION.md), [rencana](IMPLEMENTATION_PLAN.md), [acceptance](ACCEPTANCE_CRITERIA.md), [keputusan](DECISION_LOG.md). |
| A1 — Integrasi main | Selesai · PASS WITH NOTES | Review Claude atas `95642da` selesai. [Review A1](execution/A1_REVIEW.md) |
| A2 — Security Hardening | Selesai · PASS WITH NOTES · Rollout NOT READY | Review Claude atas `23d4d37` selesai tanpa security blocker. [Review A2](execution/A2_REVIEW.md) |
| M1 — Hotfix Cuti lintas tahun (R-01, R-04) | Belum disetujui untuk eksekusi | [Review A1](execution/A1_REVIEW.md) |
| M2 — Hardening akses Honorarium (R-02, R-03) | Belum disetujui untuk eksekusi | [Keputusan](DECISION_LOG.md) |
| B1 — Inventory, expand dan rollback | Bukti lokal dan staging diterima dengan catatan. Gate B1 terbuka. | SHA deployment Production terverifikasi. Binding live, ledger dan katalog Development/Production, RBAC, consumer dan Usage masih terbuka. Production NOT READY. [Asesmen gate](execution/B1_FINAL_REPORT.md) |
| C1 dan fase selanjutnya | Menunggu pembukaan | Conditional GO C1 pada fixture terisolasi diajukan kepada PO. Scope fase berikutnya mengikuti gate masing-masing. |

Catatan scope 11 Desember 2026. Perubahan workspace berupa sepuluh dokumen rencana. Tidak ada perubahan application code, eksekusi SQL, merge atau deployment.

## Verifikasi lokal

- `npm.cmd test` dengan DATABASE_URL dummy loopback, exit 0. Lulus 547 tes di 65 file pada Node v22.12.0.
- `git diff --check`, exit 0. Validasi terpisah dokumen baru menemukan 10 file dan 0 tautan relatif rusak.
- Build belum dijalankan. Node lokal di bawah batas ^22.13.0 untuk seri 22. Validasi DB nyata, perangkat dan scheduler belum dilakukan.

## Rekonsiliasi final 11 Desember 2026

Baseline 02e9dbc, checkpoint aplikasi 4ed33ec. Enam file review Claude ada di commit 02e9dbc. Status: spesifikasi siap review Product Owner, AF-01–AF-21 belum diimplementasikan dan AF-22 ditutup pada dokumen. Cakupan PO-01–08 dan OD-01–10 dicatat. Gate A–F menunggu pembukaan. Bukti eksternal yang masih diperlukan meliputi inventory Dev/Prod, grant aktual, compliance organisasi, scheduler/after benchmark, provider location, purge dan perangkat fisik. A1 adalah unit pertama yang direkomendasikan. [Arsitektur](FINAL_ARCHITECTURE.md) · [Matrix](REVIEW_RESOLUTION_MATRIX.md) · [Unit](IMPLEMENTATION_TASKS.md)

## Eksekusi A1 — 11 Desember 2026

Product Owner membuka A1. Integrasi origin/main 91ab621 ke branch kerja dengan base 35544ea selesai. Konflik Cuti mempertahankan emit atomik dan label approver efektif main. Node 22.24.0, typecheck/build lulus, ESLint 0 error dan 12 warning baseline, Vitest 552/66 dan regresi terfokus 215/35 lulus. Status siap independent review Claude. A2 menunggu review dan persetujuan. [Laporan A1](execution/A1_REPORT.md)

## Review A1 — 11 Desember 2026

Review independen Claude atas commit 95642da selesai dengan putusan PASS WITH NOTES. Integritas merge terverifikasi, Vitest 552/66 dan regresi terfokus 215/35 lulus, typecheck dan lint 0 error. A1 ditutup. [Laporan review](execution/A1_REVIEW.md)

## Eksekusi A2 — 11 Desember 2026

Product Owner membuka A2 setelah review A1. Rekap raw dan efektif memakai scope sesi atau `absensi:report_all`, detail lintas pegawai juga memerlukan `absensi:location_detail`, dan mutasi geofence memerlukan `absensi:manage`. Claude meninjau perubahan dan bukti AF-06/AF-07 pada branch kerja. Approval rollout production mengikuti inventory B1 dan gate release.

Validasi Node 22.24.0 lulus untuk typecheck, lint (0 error dan 12 warning baseline), suite penuh 581/68, regresi terfokus 221/30, build production sintetis dan pemeriksaan diff.

- R-01 dan bagian Cuti dari R-04 masuk hotfix Cuti lintas tahun terpisah. Pembukaan hotfix menunggu Product Owner.
- R-02/R-03 telah diaudit. Keputusan akses Honorarium menunggu Product Owner.
- R-05 masuk catatan inventory B1. R-06 ditutup melalui pembaruan tracker ini.

[Laporan A2 dan handoff Claude](execution/A2_REPORT.md) · [Matriks resolusi](REVIEW_RESOLUTION_MATRIX.md)

## Review A2 — 11 Desember 2026

Review keamanan independen Claude atas commit 23d4d37 selesai. Implementasi PASS WITH NOTES tanpa temuan Critical, High atau Medium, A2 ditutup. Rollout production NOT READY sampai inventory grant (B1), gate schema AF-01/AF-13 dan verifikasi staging selesai. `origin/main` masih memuat celah AF-06/AF-07. Vitest 581/68 dan regresi terfokus 221/30 lulus, typecheck dan lint 0 error, 10 tes negatif sementara pada Postgres in-memory lulus. Catatan Low N-01–N-04 diajukan untuk perbaikan sebelum rilis atau pada B1. [Laporan review](execution/A2_REVIEW.md)

## Keputusan Honorarium dan unit maintenance — 11 Desember 2026

Product Owner menyetujui kebijakan R-02 (View + Export wajib) dan R-03 (`jadwal_ujian:view` tetap dapat membaca batch, tanpa rekap finance atau ekspor otomatis). Rincian di [Decision Log](DECISION_LOG.md). Kode belum diubah. Dua unit maintenance terpisah dicatat dan **belum mendapat persetujuan eksekusi**:

- **M1 — Cuti Cross-Year Configuration Fix** (R-01 dan R-04).
- **M2 — Honorarium Access Hardening** (R-02 dan R-03).

## Persiapan penutupan gate B1 — 11 Desember 2026

Tindak lanjut B-01–B-04 pada commit `f4a2d85` memenuhi kriteria dokumen dan tes berdasarkan diff dan bukti review lokal. Pemetaan offline mengonfirmasi `DATABASE_URL` lokal berbentuk endpoint Neon pooled dengan nama database yang cocok dengan catatan Development. Identitas project/branch, isolasi Development, binding Preview/Production dan target staging masih menunggu konfirmasi PO. Prosedur inventory read-only, pembanding katalog dari replay SQL, rehearsal dan pengukuran CU tersedia untuk tahap setelah approval. Gate B1 dan rilis tetap terbuka. [Follow-up B1](execution/B1_FOLLOWUP.md)

Inventaris read-only staging disetujui PO dan selesai pada `arka-pengembangan` / `neondb` (PostgreSQL 18.7). Terdapat 0 tabel di `public`; ledger dan FK Cuti belum ada. Gate menunggu persetujuan bootstrap baseline sintetis dan penetapan target restore terpisah. Binding Preview dan Production serta inventaris live masih terbuka. [Bukti staging](execution/B1_FOLLOWUP.md#inventaris-read-only-staging--11-desember-2026)

Bootstrap baseline staging disetujui PO dan selesai pada `arka-pengembangan` / `neondb`. Verifikasi read-only membuktikan 143 tabel, satu akun sintetis nonaktif, serta FK Cuti tervalidasi. Gate menunggu target restore dan persetujuan rehearsal expand staging. [Bukti bootstrap](execution/B1_FOLLOWUP.md#bootstrap-baseline-staging--11-desember-2026)

Rehearsal salinan baseline Neon dan expand staging 0084–0089 lulus. Branch restore cocok pada 3.351 entri katalog dan satu fixture, rollback 0086 serta penerapan ulang lulus, dan koneksi baru memverifikasi enam checksum serta empat rollout `off`. Smoke dan rollback aplikasi dua generasi, pengukuran CU, inventaris live, serta gate target production masih terbuka. [Hasil rehearsal](execution/B1_FOLLOWUP.md#rehearsal-restore-dan-expand-staging--11-desember-2026)

Review Claude atas rehearsal: expand staging PASS WITH NOTES, bukti restore parsial (salinan branch). Temuan S-01–S-05 tercatat, tanpa Critical atau High. Gate B1 tetap terbuka dan production NOT READY. [Review rehearsal](execution/B1_REVIEW.md#review-rehearsal-restore-dan-expand-staging--11-desember-2026)

Tindak lanjut review staging S-01–S-05 menambahkan runner tanpa credential, replay independen PostgreSQL 18 (0 selisih katalog), restore arsip sintetis terukur dari Neon ke loopback, peta beda baseline historis dan status approval terkini. Node 24.13.0 lulus 592/69, termasuk B1 11/11. Smoke Neon pooled membuktikan producer bersama dan concurrency konfigurasi pada fixture terbatas. Workflow modul/UI lengkap, fallback aman dua generasi, delta CU-hour, dan gate live masih terbuka. [Bukti review ulang](execution/B1_FOLLOWUP.md#tindak-lanjut-s-01s-05--bukti-untuk-review-ulang)

Review ulang Claude: S-02–S-05 ditutup, S-01 ditutup dengan catatan. Catatan baru S-06 (rollback 0086 belum ada di runner) dan S-07 (build belum tercatat), keduanya Low. Gate B1 tetap terbuka dan production NOT READY. [Review ulang](execution/B1_REVIEW.md#review-ulang-tindak-lanjut-s-01s-05--11-desember-2026)

S-06 rollback/retry 0086 di loopback PostgreSQL 18 dan S-07 build Node 24 dengan binding aman lulus. Bukti katalog disalin sebelum build. Smoke enam workflow kandidat pada Neon pooled dan kompatibilitas terbatas kode main lama pada schema expand lulus. B1-D1 mencatat pilihan restore terukur. B1-D2 menunda rollback aplikasi dua generasi sampai menjelang rilis dan menjadikannya gate wajib sebelum merge ke main atau deployment. B1 dan gate live tetap terbuka. [Bukti S-06/S-07](execution/B1_FOLLOWUP.md#tindak-lanjut-s-06-s-07-dan-workflow--bukti-review-ulang) · [Keputusan B1](DECISION_LOG.md#keputusan-product-owner-untuk-b1)

Review Claude: S-06 dan S-07 ditutup, smoke workflow dan kompatibilitas terbatas diterima. Sisa B1: verifikasi live, inventaris grant dan konsumen, delta CU-hour, review akhir. Rollback dua generasi wajib sebelum merge (B1-D2). Production NOT READY. [Review](execution/B1_REVIEW.md#review-ulang-s-06-s-07-dan-workflow--11-desember-2026)

## Keputusan PO dan checkpoint C1 — 11 Desember 2026

B1-D3 memberi conditional GO setelah Codex mengonfirmasi kontrak dan fixture disposable. B1-D4 mengizinkan persiapan persetujuan read-only terpisah per target. B1-D5 memprioritaskan bukti Usage dan mensyaratkan persetujuan tambahan untuk benchmark atau rehearsal ulang. [Keputusan](DECISION_LOG.md#keputusan-product-owner-untuk-b1) · [Handoff C1](execution/C1_HANDOFF.md)

C1 READY untuk DeepSeek. Codex memverifikasi 0083–0090 pada PostgreSQL 18.1 disposable dengan Node 24.13.0, seed berulang, 780 pasangan sintetis, constraint dan advisory lock dua sesi. Schema dan migration tetap milik Codex. B1 tetap terbuka dan B1-D2 wajib sebelum merge/deployment. [Bukti fixture dan kriteria C1](execution/C1_HANDOFF.md)

Checkpoint C1 `ee2b1b28943900f2cdf505f5864fe620452f9287` didorong ke branch kerja. Paket B1 RO-DEV dan RO-PROD, inventaris binding/RBAC/API serta permintaan metadata Usage siap diajukan ke PO. Approval terpisah masih diperlukan per target. [Paket persetujuan B1](execution/B1_FINAL_REPORT.md#paket-persetujuan-read-only-b1-d4)

## C1-REVIEW — 11 Desember 2026

Review Codex terhadap implementasi DeepSeek `8d955d1ccf71af2c0038d7b5585d311b05affc6f` menghasilkan **FAIL / REMEDIATION REQUIRED**. Smart Validation grup, konsistensi historis, dan deadlock writer clock-out/edit menjadi acceptance blocker. DeepSeek memegang C1-R01–R05 pada branch implementasi. Codex memegang re-review, schema dan migration. C1 tetap terbuka dan C2 BLOCKED. B1 dan B1-D2 tetap menjadi gate rilis terpisah. [Temuan, hasil tes dan handoff remediation](execution/C1_REVIEW.md)

## Re-review C1 — 12 Desember 2026

SHA remediasi `3fa8823294eaae9669b3221168f963779ef44384` tetap **FAIL / REMEDIATION REQUIRED**. Lima action existing tetap memakai guard lama. Probe PostgreSQL membuktikan versi superseded yang disimpan sebagai draft bisa dipublish ulang, publish biasa menerima token konfirmasi invalid, serta anggota baru lolos dari revalidasi affected set saat commit menunggu group lock. B1 PG 11/11 dan C1 PG 10/10 lulus. DeepSeek memegang perbaikan aplikasi dan race. Codex memegang perubahan schema untuk state `superseded` dan re-review. C1 terbuka, C2 BLOCKED, B1 terbuka, Production NOT READY. B1-D2 tetap wajib. [Re-review dan tindak lanjut](execution/C1_REREVIEW.md)

## Penyelesaian scope C1-D1 — 12 Desember 2026

Codex mengambil alih scope jadwal tetap weekday/weekend dan override individu. Verdict C1 lokal **PASS WITH NOTES**, 46 tes serial lulus tanpa skip, termasuk 11 B1 PG, 10 C1 PG, dan golden parity 780 pasangan. Mutasi roster, membership dan libur grup mempertahankan jalur legacy. Jadwal tetap efektif hari ini memakai Smart Validation, `0091` dan status terminal `superseded`. Pemeriksaan browser manual belum dilakukan. B1 tetap terbuka, Production NOT READY, dan B1-D2 tetap wajib. Pembukaan C2 mengikuti gate tersendiri. [Penyelesaian C1](execution/C1_FINALIZATION.md)

## C2 — Clock jadwal tetap dan Penugasan — 12 Desember 2026

Dikerjakan dari `e14b7dd` atas instruksi pemilik, tanpa roster. Hari terjadwal memakai alur clock existing. Di luar jadwal (off, libur, jadwal belum tersedia), Clock In wajib memilih Penugasan milik pegawai pada tanggal yang sama, berstatus selain dibatalkan, dan disimpan di `absensi_karyawan.penugasan_id` (migrasi aditif `0092`, belum dieksekusi di lingkungan mana pun). Tes PostgreSQL C2 1/1 dan regresi C1+C2 11/11 lulus, suite penuh 607 lulus/11 skip, typecheck lulus, lint 0 error. Uji UI perangkat, eksekusi `0092` (D-01), dan review Codex masih terbuka. Perubahan belum di-commit. [Checkpoint dan bukti C2](execution/C2_CHECKPOINT.md)
## C2 lanjutan — Sesi Penugasan terpisah dari absensi harian — 12 Desember 2026
Dikerjakan dari `10d46f5` atas instruksi pemilik untuk menutup sebagian gap C2-K7: pegawai yang punya sesi harian pada work date yang sama (mis. shift 09–16 lalu Penugasan 19–21) dapat mencatat sesi Penugasan terpisah. Sesi disimpan di tabel baru `attendance_penugasan_sessions` (migrasi aditif `0093`, belum dieksekusi di lingkungan mana pun), bukan sesi kedua di `absensi_karyawan`. Action baru `clockInPenugasan`/`clockOutPenugasan`, jendela Clock In 60 menit sebelum mulai, GPS/mode mengikuti grup, guard saling-blokir dengan sesi harian, Clock Out tanpa tenggat, dan daftar/detail Penugasan mengutamakan sesi terpisah (`sumber: sesi_penugasan`). Typecheck lulus, ESLint 0 error pada file berubah, suite penuh 596 lulus/23 skip tanpa `C1_PG_BIN` (kasus PG C2 baru ter-skip). Eksekusi `0093` (D-01), run tes PG dengan binary, UI pemicu, dan review Codex masih terbuka. Perubahan belum di-commit. [Checkpoint dan bukti](execution/C2_CHECKPOINT.md#c2-lanjutan--sesi-penugasan-terpisah-dari-absensi-harian)

### C2 — Integrasi kartu dan regresi PostgreSQL lokal

Dilanjutkan dari `334cadb`. `ClockInOutCard.tsx` menampilkan sesi Penugasan dari status server, memanggil action Clock In/Out Penugasan, dan menyegarkan status setelah aksi. Sesi tetap dapat diakses setelah absensi reguler selesai. Tes regresi di `c2-clock-postgres.test.ts` memeriksa status aksi dan baris kedua sesi pada work date yang sama. Verifikasi browser dan penerapan migrasi di lingkungan bersama masih terbuka.

- `npx vitest run src/__tests__/server/c2-clock-postgres.test.ts --no-file-parallelism` dengan `C1_PG_BIN` PostgreSQL 18, exit 0, 2/2 lulus. Fixture loopback menerapkan migrasi hingga `0093`. Absensi reguler 09.00–16.00 WIB dan sesi Penugasan 19.00–21.00 WIB tersimpan terpisah pada tanggal yang sama.
- `npm run typecheck` dan `npx eslint src/components/absensi/ClockInOutCard.tsx src/__tests__/server/c2-clock-postgres.test.ts` masing-masing exit 0.

### D-01 — Migrasi C1/C2 di Development

Setelah dashboard dev gagal membaca `checkout_expected_at`, pemeriksaan read-only pada koneksi aplikasi menunjukkan ledger hanya sampai `0089`. Pada Neon Development `manajemen_surat_dev`, checksum `0084`–`0089` cocok. Migrasi `0090`–`0093` dan entri ledger diterapkan dalam satu transaksi lewat koneksi direct, exit 0. Verifikasi pasca-commit dan smoke read-only via koneksi aplikasi lulus, termasuk kolom checkout dan tabel sesi Penugasan. Uji browser masih terbuka.

## C3 — Koreksi absensi reguler

Dilanjutkan dari `bf420a1`. AF-09, AF-10, dan AF-20 diterapkan pada server action koreksi. Pengajuan dengan approver yang belum tersedia, tidak memenuhi syarat, atau sama dengan pemohon masuk antrean penetapan. Pengelola dapat menunjuk approver pengganti dan pemohon tidak dapat mengalihkan pengajuannya sendiri. Data dasar yang berubah memblokir persetujuan dan penolakan tetap dapat dilakukan. Rollout `attendance_correction` membatasi pengajuan baru. Pengajuan pending masih dapat diputuskan.

- `npx vitest run src/__tests__/server/c2-clock-postgres.test.ts --no-file-parallelism` dengan `C1_PG_BIN` PostgreSQL 18, exit 0, 3/3 lulus. Fixture sintetis dengan migrasi hingga `0093` menguji pengajuan, keputusan, dan rekap efektif. Persetujuan paralel menulis satu event persetujuan. Koreksi jam masuk dan pulang tampil di rekap setelah disetujui, sementara catatan dan seluruh baris reguler asli beserta sesi Penugasan di tanggal yang sama tetap tersimpan.
- `npx vitest run src/__tests__/server/phase3-correction-actions.test.ts src/__tests__/server/phase3-correction-lib.test.ts src/__tests__/server/phase3-correction-validator.test.ts`, exit 0, 40/40 lulus. `npm run typecheck` dan ESLint pada file TS/TSX yang diubah, exit 0.
- Bukti PostgreSQL memakai action dan rekap server dengan identitas serta capability fixture. Uji browser dan aktivasi rollout di lingkungan bersama masih terbuka. C3 memakai skema yang sudah ada.

### C3 — Perbaikan timeline detail

Uji manual di Development berhasil mengirim pengajuan dan memunculkan notifikasi, lalu menemukan `RangeError` pada detail. Timeline kini meneruskan nilai waktu kosong sebagai `null` dan menampilkan tanda pisah untuk waktu kosong atau tidak valid. `npx vitest run src/__tests__/lib/attendance-correction-detail.test.tsx` lulus 1/1, exit 0, untuk usulan satu sisi dan riwayat persetujuan dengan jam asli kosong. Browser belum diuji ulang.

## D1 — Preflight reminder sintetis (12 Desember 2026 WIB)

Baseline `bea1f7d` pada `refactor/attendance-simplification`. Route cron reminder dan worker push tersedia. Izin staging B1 mencakup smoke fixture dengan scheduler dan delivery eksternal nonaktif. Lingkungan lokal belum memiliki konfigurasi cron dan VAPID, serta tidak tersedia target akun uji dengan subscription aktif yang terverifikasi. Pengiriman end-to-end belum dijalankan dan jeda belum terukur.

Verifikasi lokal `npm exec -- vitest run src/__tests__/server/phase4-reminder-route.test.ts src/__tests__/server/phase4-reminder-worker.test.ts src/__tests__/server/push-delivery-worker.test.ts src/__tests__/server/web-push.test.ts` lulus 27/27, exit 0. D2 masih menunggu bukti D1 tentang penerimaan push pada akun uji, cadence, dan recovery scheduler.

Tindak lanjut lokal pada baseline yang sama memakai PostgreSQL 18 disposable, cron bearer dan VAPID khusus lokal, serta satu akun sintetis. Login, dry-run route reminder dan preflight route push berhasil (HTTP 200). Setelah subscription browser terdaftar, runner lokal membuat dua tahap reminder untuk akun yang sama dan menjadwalkan tick satu menit dengan tick kedua dilewatkan. Seluruh konfigurasi dan alat sementara disimpan di path yang diabaikan Git.

Percobaan awal tersuppress dengan `INVALID_OR_NONWORK` karena fixture belum memiliki membership efektif. Setelah memperbaiki fixture dan memverifikasi jadwal lewat resolver, `node .c1-local-d1-tools/ticks.cjs` exit 0. Tick 10.57 WIB menghasilkan satu event dengan due-to-evaluation 586 ms. Tick 10.58 WIB sengaja dilewatkan. Tick 10.59 WIB memproses job yang tertinggal dan menghasilkan satu event dengan due-to-evaluation 64.582 ms. Tidak ada event duplikat atau expired pada kedua tick.

Worker mengambil satu delivery di tiap tick, keduanya berakhir `unknown` dan `accepted: 0`. Tidak ada konfirmasi browser sehingga trigger-to-received belum terukur. Diagnostik lokal mengidentifikasi `TypeError` sebelum pemanggilan provider. `web-push@4.0.0` mengekspor `sendNotification` sebagai named export, sementara worker memakai default import. Pemulihan scheduler lokal terbukti untuk satu tick terlewat. D2 masih terblokir oleh interop Web Push dan verifikasi ulang end-to-end.

Verifikasi perbaikan named import pada `src/server/lib/web-push.ts` memakai akun, subscription dan PostgreSQL lokal yang sama dengan reminder fixture baru. `node .c1-local-d1-tools/ticks.cjs` exit 0. Tick 11.04 WIB menghasilkan satu event, satu push diterima provider dan dikonfirmasi browser 6,895 detik setelah trigger. Tick 11.05 WIB sengaja dilewatkan. Tick 11.06 WIB mengambil job yang tertinggal dan menghasilkan satu push yang dikonfirmasi browser 3,321 detik setelah trigger pemulihan (63,322 detik sejak due). Tidak ada duplikat, expiry atau retry. `npm run typecheck`, empat suite Vitest reminder dan Web Push (27/27), serta `git diff --check` exit 0. Blocker interop Web Push untuk D2 tertutup secara lokal. Cadence dan recovery scheduler eksternal serta kapasitas staging belum diukur.

## D2 — Reminder Absensi lokal (12 Desember 2026 WIB)

Basis `dec5dac` pada `refactor/attendance-simplification`. PO-07 menetapkan −15/+30 menit untuk masuk dan +5/+30 menit untuk pulang. Saat ada izin parsial, perhitungan memakai awal dan akhir interval wajib yang tersisa. Tahap awal kedaluwarsa saat jam mulai dan tiga tahap lain sepuluh menit setelah due. Mode `on-demand` membaca jadwal WIB di sekitar tick, termasuk pre-in lintas hari dan pulang shift malam, lalu memakai antrean existing untuk job yang masih dalam jendela. Mode `shadow` hanya membaca dan melaporkan perbedaan terhadap proyeksi. Variabel kosong mempertahankan jalur proyeksi. Ubah mode pada calon rilis staging setelah membandingkan metrik shadow.

Event key, unique constraint, claim lease dan guard Web Push existing tetap dipakai. Clock masuk atau pulang menutup tahap pada sisi terkait. Bila jadwal berubah setelah enqueue, delivery yang belum mencoba provider dapat ditunda ke jendela baru memakai event yang sama. Snapshot absensi tetap read-only untuk on-demand. Tidak ada migrasi skema.

- `npm test` exit 0, 598 lulus dan 25 tes opt-in dilewati. `npm run typecheck`, ESLint untuk file TS yang diubah dan `git diff --check` exit 0.
- `npm exec -- vitest run src/__tests__/server/d2-reminder-postgres.test.ts` dengan `C1_PG_BIN` PostgreSQL 18 disposable, exit 0, 1/1. Cron overlap dan replay menghasilkan satu event per tahap, tick terlewat dipulihkan, shadow bebas tulis, stage kedaluwarsa tidak dikirim, jadwal bergeser menunda antrean, dan jam masuk/pulang yang tercatat sebelum maupun setelah enqueue menahan push terkait.
- `node .c1-local-d1-tools/ticks.cjs` exit 0 dengan cron lokal on-demand, tanpa job proyeksi yang dibuat sebelumnya. Browser menerima satu reminder masuk 9,685 detik sejak tick 11.20 WIB. Tick 11.21 WIB dilewatkan. Browser menerima satu reminder pulang 3,617 detik sejak tick pemulihan 11.22 WIB, atau 63,621 detik sejak due. Provider menerima masing-masing satu delivery, tanpa retry atau duplikat.
- `npm run build` pada salinan lokal dengan konfigurasi loopback dummy exit 0. Turbopack melaporkan warning file tracing pada route file dan sertifikat.
- Uji cron Hostinger, parity shadow dengan fixture staging, Web Push staging, cadence dan kapasitas menjadi gate sebelum merge ke `main`.

## Penyesuaian batas clock-in dan clock-out — 12 Desember 2026 WIB

Basis `7213002` pada `refactor/attendance-simplification`. Clock-in dan clock-out shift managed satu tanggal dibuka sesuai jendela awal existing dan ditutup saat pergantian tanggal pada 00.00 WIB. Clock-in setelah jam pulang menyimpan jam aktual dan keterlambatan. Shift lintas tanggal tetap memakai akhir shift untuk clock-in dan grace delapan jam untuk clock-out. Fakta checkout lama tetap dibaca dengan grace yang sebelumnya berlaku. Reminder memakai offset D2 dengan expiry dipotong pada batas aksi terkait. [Keputusan clock](DECISION_LOG.md#batas-clock-untuk-shift-reguler--12-desember-2026)

- `npm test` exit 0, 599 lulus dan 25 tes opt-in dilewati. `npm exec -- vitest run src/__tests__/server/phase2-clock-effective-rbac.test.ts src/__tests__/server/phase4-reminder-timing.test.ts` exit 0, 11/11.
- `npm exec -- vitest run src/__tests__/server/c2-clock-postgres.test.ts src/__tests__/server/d2-reminder-postgres.test.ts --no-file-parallelism` dengan `C1_PG_BIN` PostgreSQL 18 loopback disposable exit 0, 4/4. Clock-in terhitung terlambat setelah jam pulang, clock-out reguler diterima pada 23.59.59,999 WIB, dan tepat 00.00 WIB kedua aksi beralih ke tanggal berikutnya. Clock-in shift lintas hari pada 01.00 WIB dan clock-out sesudah shift berakhir tetap memakai tanggal asal.
- Tidak ada migrasi. Cron Hostinger dan Web Push staging tetap menjadi gate sebelum merge ke `main`.

## E1 — Penyederhanaan Kelola Absensi (12 Desember 2026 WIB)

Dikerjakan dari `c6c0e4c` pada `refactor/attendance-simplification` atas instruksi pemilik. `/absensi/kelola` kini berisi Jadwal, Pegawai, Pengecualian, Lokasi GPS dan Kalender Libur. Tab Shift dan Roster dihapus dari tampilan. Action, tabel dan data roster tetap ada. Admin mengisi jam weekday/weekend dan tanggal efektif. Versi shift dicocokkan atau dibuat lewat action existing (kode kelolaan `JDW_*`), lalu jadwal diterbitkan lewat draf, pratinjau dan commit existing. Jam antarhari yang berbeda pada blok yang tidak diubah dipertahankan. Tidak ada perubahan server action, skema atau migrasi.

- `npm test` exit 0, 603 lulus dan 25 tes opt-in dilewati. `npm run typecheck` exit 0, ESLint pada file berubah 0 error. `next build` pada salinan dengan binding dummy exit 0.
- Alur browser Chrome headless pada fixture PostgreSQL 18 loopback dengan data sintetis, desktop 1366×900 dan mobile 390×844: tambah lokasi, buat grup, terbit jadwal efektif hari ini, tempatkan pegawai, pengecualian jam khusus, ubah jadwal dengan tanggal efektif mendatang, libur grup. Semua lolos, tanpa error browser atau overflow horizontal. Versi jadwal lama tetap tersimpan.
- Gap: belum diuji pada perangkat fisik, tema gelap dan PWA. Daftar pengecualian tersimpan belum ditampilkan karena belum ada action baca. Review Codex terbuka. Gate B1 dan B1-D2 tidak berubah.

### Review Codex E1

**Perlu perbaikan** pada `dcc9e27281db0e80ed08093a2b96a730c87688c7`.

1. P2. Pratinjau memakai draf pertama yang ditemukan untuk grup. Membuka lalu membatalkan pratinjau bisa menimpa draf existing dengan tanggal atau isi berbeda, termasuk draf admin lain. Pisahkan draf milik percobaan edit ini dari draf existing. Uji bahwa draf lama tetap bisa diterbitkan dengan isinya semula setelah pratinjau dibatalkan. [GroupScheduleCard](../../../src/components/absensi/manage/GroupScheduleCard.tsx#L261)
2. P2. Saat blok jam tidak berubah, hari dengan shift arsip mengambil jam hari pertama dalam blok. Contoh: Senin–Kamis 09.00–18.00 dan Jumat 09.00–16.00 dengan shift Jumat diarsipkan. Mengganti lokasi saja bisa mengubah Jumat menjadi 09.00–18.00. Gunakan timing versi yang dirujuk pada masing-masing hari saat perlu mencocokkan atau membuat padanan aktif. [planWeek](../../../src/lib/attendance-schedule-form.ts#L181)

Verifikasi Codex pada SHA review: `git diff --check dcc9e27^ dcc9e27` exit 0, `npm test` exit 0 dengan 603 lulus dan 25 dilewati, serta `npm exec -- vitest run src/__tests__/lib/attendance-schedule-form.test.ts` exit 0 dengan 4 lulus. Temuan berasal dari penelusuran kode. Uji browser, PostgreSQL opt-in, typecheck, lint dan build dari handoff belum diulang pada review ini. Gate B1 dan B1-D2 tetap berlaku.

### Perbaikan temuan review E1

Perubahan di atas `dcc9e27`. Commit atas instruksi pemilik. Menunggu review ulang Codex.

1. Setiap percobaan simpan membuat draf baru dan tidak menyentuh draf existing.
2. Hari dengan shift arsip pada blok yang tidak diubah dicocokkan dengan jam versi yang dirujuk hari itu.
3. Action baru `discardAttendanceGroupVersionDraft` menghapus draf percobaan saat pratinjau dibatalkan, gagal atau basi. Action ini memerlukan `absensi:manage`, hanya menghapus draf milik pemanggil yang belum pernah terbit, dan menulis audit log. Tidak ada perubahan skema atau migrasi.

- `npm test` exit 0, 605 lulus dan 26 dilewati. `npm run typecheck`, ESLint pada file berubah dan `git diff --check` exit 0.
- `npx vitest run e1-group-schedule-draft attendance-schedule-form` exit 0, 6/6.
- `npx vitest run c1-group-change-postgres` dengan `C1_PG_BIN` PostgreSQL 18 disposable exit 0, 4/4. Draf milik pihak lain dan versi terbit ditolak saat dihapus, dan draf lama tetap bisa diterbitkan dengan isi semula.
- `next build` pada salinan dengan binding dummy exit 0.
- Chrome headless desktop pada `next dev` dan fixture PostgreSQL 18 sintetis: batal pratinjau menghapus draf percobaan, draf lama utuh, simpan setelah batal terbit, tanpa exception halaman.
- Gap: draf percobaan bisa tertinggal bila tab ditutup atau koneksi putus saat dialog pratinjau terbuka.

### Review ulang Codex E1

**Perlu perbaikan** pada `16bcd8bad595d60adf27092d9f00e1bc8387a21f`. Dua temuan awal tertutup. Setiap percobaan membuat draf terpisah dan jam shift arsip dipertahankan per hari.

- P1. Penghapusan draf tidak memakai lock grup yang dipakai commit penerbitan. Jika penghapusan terjadi setelah penerbitan selesai memvalidasi ulang draf tetapi sebelum update, penerbitan bisa menandai versi yang berlaku pada tanggal yang sama sebagai `superseded`, lalu update draf yang telah hilang mengenai nol baris. Transaksi masih dapat mengembalikan sukses. Sinkronkan penghapusan dengan lock grup dan pastikan update penerbitan benar-benar mengubah satu baris atau transaksi dibatalkan. Tambahkan uji dua sesi PostgreSQL untuk kedua urutan. [Action hapus](../../../src/server/actions/attendance-management.ts#L1023) · [Mutasi penerbitan](../../../src/server/lib/attendance-group-plans.ts#L290)
- P2. Action baru membolehkan penghapusan semua draf milik pemanggil, termasuk draf biasa yang sudah ada. Kontrak yang diserahkan hanya mencakup draf percobaan. Ikat penghapusan pada draf yang memang dibuat untuk pratinjau, atau minta persetujuan pemilik untuk cakupan hapus semua draf sendiri. Uji kasus draf biasa milik pemanggil.

Verifikasi Codex: `npm test` exit 0, 605 lulus dan 26 dilewati. `npm run typecheck` dan `git diff --check 16bcd8b^ 16bcd8b` exit 0. Temuan berasal dari penelusuran transaksi dan kondisi penghapusan. Uji browser, PostgreSQL opt-in, lint dan build dari handoff belum diulang pada review ini.

### Perbaikan temuan review ulang E1

Perubahan di atas `16bcd8b`. Commit atas instruksi pemilik. Menunggu review ulang Codex.

- P1. Hapus draf mengambil lock grup yang sama dengan penerbitan. Penerbitan wajib memperbarui tepat satu baris; bila tidak, transaksi batal (termasuk supersede) dan hasilnya `PREVIEW_STALE`.
- P2. Hapus dibatasi ke draf percobaan. Simpan draf dengan `trial: true` menghasilkan id berawalan `grpvt_`; action hapus menolak id lain. Tanpa perubahan schema. Draf yang dibuat sebelum perbaikan ini tidak bisa dihapus lewat action.
- Uji PostgreSQL 18 (`C1_PG_BIN`, `c1-group-change-postgres.test.ts`): exit 0, 7/7. Mencakup dua sesi untuk kedua urutan lock, rollback saat draf hilang sebelum terbit, dan draf biasa milik pemanggil. Tanpa lock pada action hapus, kedua uji urutan gagal.
- `npm test` exit 0, 605 lulus, 29 dilewati. `npm run typecheck`, ESLint pada file berubah dan `git diff --check` exit 0.
- Belum diulang: uji browser dan `next build`.

### Smoke test pemilik E1

Pemilik melaporkan smoke test browser pada dev server lokal berjalan normal (12 Desember 2026 WIB). Rincian butir yang diuji tidak dicatat, jadi mobile, tema gelap, PWA dan perangkat fisik tetap dianggap belum terverifikasi. `next build` belum diulang setelah `0c7737c`. Review ulang Codex masih terbuka.

- Temuan pemilik: dialog Tambah Lokasi di Kelola belum punya pencarian lokasi (sudah ada di dialog legacy, diminta BR-04/AC-04). Belum dikerjakan.

### Pencarian lokasi E1 dan cek tampilan

Perubahan di atas `fa119cc`. Commit atas instruksi pemilik. Menunggu review Codex. Pemilik memilih pencarian tanpa autocomplete.

- Dialog Tambah Lokasi di Kelola kini punya tombol Cari (Nominatim, hanya saat tombol atau Enter), tempel koordinat atau link Google Maps panjang, dan "Gunakan lokasi saya". Parser koordinat dipindah ke `src/lib/location-coords.ts` dan dipakai juga oleh dialog legacy, kini dengan cek rentang lat/lng.
- AC-04 belum penuh: autocomplete ditunda sampai provider disetujui pemilik (usulan lama Geoapify lewat proxy server, backend oleh Codex).
- `npm test` exit 0, 607 lulus dan 29 dilewati. `npm run typecheck`, ESLint pada file berubah dan `git diff --check` exit 0. `next build` pada salinan dengan env dummy exit 0.
- Chrome headless pada fixture PostgreSQL 18 sintetis: 390 px terang dan gelap, 320 px gelap, desktop gelap. Lima tab, dialog lokasi (cari lewat Nominatim asli, pilih, simpan) dan pratinjau jadwal lalu batal. Tanpa scroll horizontal, tanpa exception halaman, tanpa draf percobaan tersisa.
- Catatan: banner global "Install Aplikasi ARKA" menutupi tombol "Simpan jadwal" pada 390 px sampai ditutup. Di luar scope E1.
- Belum terverifikasi: PWA terpasang dan perangkat fisik, termasuk "Gunakan lokasi saya" dengan GPS asli.

### F1 — Preflight staging (12 Desember 2026 WIB)

Baseline `0d53341` pada `refactor/attendance-simplification`. Working tree menonaktifkan pencarian alamat publik pada dialog Kelola dan legacy. Kedua dialog memakai input koordinat/tautan Google Maps panjang dan GPS yang sama. Banner instalasi PWA sekarang berada dalam alur halaman pada viewport di bawah 1024 px sehingga ruangnya terpisah dari tombol jadwal. Pengujian sentuh pada HP fisik masih terbuka.

- `npm test` dengan `DATABASE_URL` dummy loopback, exit 0, 607 lulus dan 29 opt-in dilewati. `npm run typecheck`, ESLint untuk file TS/TSX yang diubah dan `git diff --check` exit 0.
- `node scripts/b1/rehearsal.cjs staging <direktori-sementara>`, exit 0. Koneksi direct cocok dengan fingerprint staging B1. PostgreSQL 18.7, enam entri ledger B1 sesuai checksum, empat rollout off, satu fixture bootstrap, nol indeks atau constraint invalid. Migrasi 0090–0093 masih perlu perluasan skema untuk kandidat F1.
- `fa119cc` memuat commit pengamanan A2 `23d4d37`. Diff terhadap kandidat pada action absensi, auth, statistik, guard geofence, dan API absensi kosong. Ini bukti awal untuk menilai fallback, termasuk kebutuhan membawa penonaktifan Nominatim pada dialog legacy. Artefak fallback dan latihan rollback dua generasi belum terverifikasi.
- Gate F1 masih terbuka. Deployment dan binding aplikasi staging, eksekusi flow reguler/Penugasan/koreksi, job Hostinger untuk reminder dan worker push, akun sintetis terdaftar di HP, serta latihan B1-D2 masih memerlukan verifikasi. Belum ada merge ke `main`.

### F1 — Persiapan Preview Vercel

Vercel `arka-iai-jakarta` telah memiliki override `STORAGE_ENV_PREFIX=staging-f1` dan `ATTENDANCE_REMINDER_MODE=shadow` khusus Preview branch `refactor/attendance-simplification`. `vercel.json` di working tree mengizinkan deployment dari branch itu. Pemeriksaan JSON dan `git diff --check` exit 0. Override `DATABASE_URL` branch belum ada dan default Preview saat ini satu entri dengan Production. Sebelum push yang memicu deployment, pasang dan verifikasi binding Neon staging, isolasi autentikasi dan integrasi eksternal, serta selesaikan preflight skema kandidat.

Tindak lanjut memakai CLI Vercel yang diotorisasi. Binding pooled Neon staging dan secret autentikasi, cron, serta VAPID disimpan khusus Preview branch tersebut. Cloudinary dan WhatsApp diisolasi dari kredensial Production. Runner staging memverifikasi fingerprint endpoint, enam checksum ledger, rollout off, dan satu akun fixture. Migrasi `0090`–`0093` diterapkan per transaksi bersama ledger, exit 0, lalu tabel Penugasan dan validitas CHECK checkout diverifikasi. URL autentikasi dan VAPID sementara akan diikat ke URL HTTPS Preview setelah deployment pertama.

Preview Vercel `dpl_C9rzSfZA1VNQUpUJTLgk1AgZ6PZ8` untuk commit `1351a29` berstatus READY. Auth dan VAPID sudah memakai [alias HTTPS branch](https://arka-iai-jakarta-git-refact-edd30e-niacman91-gmailcoms-projects.vercel.app). Smoke HTTP exit 0 dengan login page 200, sign-in akun admin sintetis 200, dan `/absensi/kelola` 200. Automation bypass sementara yang dibuat CLI telah dicabut dan akses anonim kembali HTTP 302 ke proteksi Vercel. Pemeriksaan DB akhir menunjukkan 10 entri ledger dan dua akun sintetis. Cron Hostinger, penerimaan Web Push pada HP, alur bisnis F1 dan B1-D2 masih terbuka. Production dan `main` tetap di luar deployment ini.

Sambungan Hostinger ke Preview terverifikasi lewat HTTP 302 proteksi Vercel. Job dry-run lima menit sudah terdaftar. Untuk smoke staging, rotasi `CRON_SECRET` hanya pada Preview branch dan buat akses berbatas 48 jam pada alias Preview. Redeploy `dpl_2nVs11QyqRW8hVrRxV4hVBMVtPqE` READY. Probe lokal dengan konfigurasi yang disiapkan untuk Hostinger mencapai route autentikasi dan menghasilkan HTTP 200, `ok=true`, `dryRun=true`, exit 0. Transfer konfigurasi privat dan output autentik dari hPanel masih menunggu operator.

Clock In WFH dari Dashboard sekitar 22.55 WIB gagal saat tab lama mengirim Server Action setelah redeploy. Log mencatat `Failed to find Server Action` pada POST Dashboard. Pemeriksaan Neon staging read-only menunjukkan nol catatan Clock In akun admin sintetis pada tanggal kerja tersebut. Service worker hanya meng-cache ikon dan favicon. Uji ulang sesudah refresh penuh masih terbuka.

Operator mengonfirmasi dry-run dari hPanel dengan `ok=true` dan `dryRun=true`. Web Push dibuka dalam mode pilot untuk satu akun sintetis. Chrome Android berhasil mendaftarkan satu perangkat aktif setelah pindah ke data seluler. Uji paksa 23.31 WIB memakai Notification Engine dengan tipe `system` dan satu delivery saja (Vitest 1/1, exit 0). Worker Preview melaporkan `claimed=1`, `accepted=1`, `retry=0`, `failed=0`. Operator mengonfirmasi notifikasi tampil di HP fisik. Uji terjadwal Pengingat Absensi melalui Hostinger masih terbuka.

### F1 — Kontrol admin Pengingat Absensi (13 Desember 2026 WIB)

Siap review di workspace lokal, basis `1351a29` pada `refactor/attendance-simplification`. Pemilik meminta kontrol terpusat untuk mematikan dan mengaktifkan reminder. Kartu Pengingat Absensi ada di Pengaturan → Sistem & Integrasi dengan izin `pengaturan:manage`. Mode `off`, `pilot`, dan `on` menggunakan rollout existing. Perubahan dan audit disimpan dalam satu transaksi.

- Diff lokal pada `src/app/(dashboard)/pengaturan/page.tsx`, `src/components/pengaturan/AttendanceReminderSettingsCard.tsx`, `src/server/actions/attendance-reminder-settings.ts`, dan `src/__tests__/server/attendance-reminder-settings.test.ts`.
- `npm run typecheck` dan `npm exec -- eslint` pada keempat file exit 0. `npm exec -- vitest run` pada suite pengaturan, reminder route, reminder worker, dan push delivery worker lulus 26 tes, exit 0 pada dua eksekusi dengan URL fixture.
- Uji browser dan penyimpanan pada PostgreSQL staging masih terbuka. Tidak ada migrasi, deployment, atau perubahan rollout live. Jadwal dan biaya polling Hostinger tetap dikelola secara terpisah.

### F1 — Final Release Readiness Review (13 Desember 2026 WIB)

**NO-GO.** Vercel mengonfirmasi Preview READY pada `1351a29` dan Production READY pada `91ab621`. Probe anonim Preview mengembalikan HTTP 302. Metadata Vercel membuktikan adanya override DB, auth, cron, VAPID, dan storage khusus branch, serta binding umum DB dan auth yang masih mencakup Production dan Preview. Fingerprint binding efektif dan isolasi integrasi eksternal tetap perlu rekonsiliasi dengan operator. Kontrol reminder di workspace belum tercakup dalam SHA Preview.

- **RELEASE BLOCKER** — Tetapkan SHA final. Uji staging terautentikasi dan periksa data untuk reguler, Penugasan, koreksi, reuse versi shift pada Jadwal/Pengecualian, Smart Validation dan tombol Simpan jadwal pada HP. Reproduksi ulang Clock In WFH setelah redeploy. Kontrak E1 menghapus tab Shift/Roster dan memakai versi shift melalui formulir jadwal. AC-04 masih membutuhkan keputusan PO untuk menerima cakupan pencarian lokasi pada kandidat.
- **RELEASE BLOCKER** — Lengkapi B1/AF-01 dan B1-D2. Cocokkan target, ledger dan katalog live sampai migration head 0093, checksum, FK Cuti, RBAC, konsumen, risiko lock dan Usage. Siapkan recovery point Production dan buktikan restore pada target terisolasi. Latih kandidat dan artefak fallback dengan AF-06/AF-07 tetap tertutup, sebelum merge.
- **RELEASE BLOCKER** — Tetapkan cakupan reminder saat rilis. Dry-run Hostinger dan Web Push manual ke HP sudah tercatat. Pengiriman reminder terjadwal, cadence/recovery, parity dan kapasitas masih terbuka sesuai gate saat ini. Jalur rilis dengan reminder off memerlukan keputusan PO dan bukti staging bahwa scheduler berhenti, absensi tetap berfungsi, serta notifikasi lintas modul dan worker push yang dipakai tetap berjalan.
- **POST-RELEASE IMPROVEMENT** — Resource Efficiency Optimization. Pantau pertumbuhan marker reminder ketika scheduler berhenti. Penjadwalan dan benchmark reminder dapat dilanjutkan setelah rilis hanya jika cakupan off disetujui dan terbukti.

Konfigurasi yang diusulkan setelah approval PO adalah rollout `attendance_reminders=off` dan hentikan job Hostinger untuk `/api/cron/attendance-reminders`. `ATTENDANCE_REMINDER_MODE` memilih evaluator. Pertahankan skema reminder karena koreksi, jadwal, libur dan saldo cuti dapat menulis marker di dalam transaksi bisnis. Pertahankan job push global dan cron deadline sesuai kanal yang digunakan.

Bukti lokal pada working tree berbasis `1351a29`, Node v24.13.0. `npm run build` dengan URL DB dummy loopback exit 0 (termasuk TypeScript, satu warning NFT). `npm exec -- eslint src scripts --no-cache` exit 0, 12 warning. Lima suite reminder, push, dan notification engine exit 0, 33/33. Suite `b1-attendance-postgres.test.ts` pada PostgreSQL disposable `arka_b1_fixture` exit 0, 11/11. `npm run verify` dihentikan pada lint root workspace. Pemeriksaan browser mendapati browser access host tidak tersedia, sehingga smoke terautentikasi belum dijalankan ulang. Perubahan review ini hanya pada tracker.

Regresi `vitest run --maxWorkers=3` dengan `C1_PG_BIN` meluluskan 630 tes di 79 file, termasuk suite PostgreSQL C1/C2/D2. Exit 1 berasal dari setup B1 yang menolak nama DB fixture yang keliru. Setelah nama target fixture dibetulkan, suite B1 lulus 11/11 seperti dicatat di atas. Total cakupan 641 tes lulus dari dua eksekusi; hasil ini belum merupakan bukti CI satu eksekusi untuk SHA final. `npm run typecheck` dan `git diff --check HEAD` exit 0. Pemeriksaan diff historis terhadap `origin/main` menemukan trailing whitespace pada dua dokumen B1.

`npm test -- --maxWorkers=6` dengan URL dummy loopback exit 0, 612 tes lulus dan 29 tes PostgreSQL opt-in dilewati. Opt-in tersebut tercakup dalam bukti per suite di atas.

### F1/B1 — Finalisasi cakupan rilis Smart Attendance

Keputusan PO untuk rilis ini menetapkan scheduled reminder off dan menghentikan job Hostinger khusus reminder setelah perubahan production disetujui. Source, skema, in-app notification dan Web Push lintas modul dipertahankan. Autocomplete AC-04, optimasi resource/polling, TanStack Query/SWR dan cleanup marker ditunda.

Review kontrol admin lokal mengonfirmasi action memakai `pengaturan:manage` melalui mapping permission, validasi mode dan penulisan audit dalam transaksi. Kontrol tersebut menambah permukaan aktivasi dari aplikasi dan belum teruji di Preview. Kandidat rilis memakai rollout existing dan mengeluarkan kontrol admin dari cakupan commit. Perubahan lokal dipertahankan di working tree.

Referensi fallback awal adalah `1351a29f1bf4bb20cb47bf0f8ff0220069d0d1a1`, artefak Preview yang telah berstatus READY. Kelayakan rollback tetap menunggu B1-D2. Status gate tetap NO-GO sampai bukti staging, inventaris production berizin, dan latihan rollback selesai. [UAT dan runbook](DEPLOYMENT_RUNBOOK.md)

#### Bukti finalisasi kandidat 598f48e

- SHA kandidat `598f48eceae7de7cd4a3c4b04f991fecbe5419f3` sudah dipush ke branch rilis. Preview `dpl_85JPRH6wtNvbFa8yc8SbwJgVXoDt` READY dan memakai alias staging. Fallback yang disiapkan `1351a29f1bf4bb20cb47bf0f8ff0220069d0d1a1`, Preview `dpl_2nVs11QyqRW8hVrRxV4hVBMVtPqE`. Kedua SHA identik untuk source aplikasi dan migrasi. Pergantian alias dan smoke setelah rollback belum dilakukan. Production terverifikasi tetap pada `91ab621`.
- Snapshot kandidat `npm run verify` lulus lint (12 warning, 0 error), typecheck dan 607 tes. Suite PostgreSQL opt-in `vitest run --maxWorkers=3 postgres.test.ts` lulus 29/29, termasuk B1 11/11. Build Vercel READY pada SHA kandidat. GitHub Actions mengembalikan nol workflow run dan repo tidak memuat workflow. Build lokal snapshot sempat terhenti karena Turbopack mendeteksi root pada direktori pengguna yang tidak bisa diakses sandbox.
- Staging read-only exit 0. Fingerprint cocok dengan target B1. Ledger 10/10 checksum untuk 0084–0093, CHECK checkout valid, tabel sesi Penugasan ada, reminder off, push pilot dan nol event reminder selama 24 jam sebelum probe. Smoke desktop terautentikasi membuka Kelola, Jadwal, Pengecualian, Absensi, Koreksi, dan inbox. Mutasi end-to-end, penerimaan Web Push pada SHA kandidat, uji tab lama dan banner PWA fisik masih terbuka.
- Cron Hostinger khusus reminder ditutup. Observasi awal masih menampilkan job dry-run setiap lima menit. Bukti hPanel terbaru dari PO pada 13 Desember 2026 WIB menunjukkan job itu sudah tidak tercantum dan tiga job WordPress lain tetap ada. Pertahankan `attendance_reminders=off` saat rilis. Pengujian scheduler reminder mengikuti aktivasi mendatang.
- RO-PROD disetujui PO. Metadata Neon mencocokkan target production ke project `arka-dev`, branch `production`, database `manajemen_surat_dev`, terpisah dari `arka-pengembangan`/`neondb`. Metadata Vercel menunjukkan override Preview khusus branch; nilai binding aktual tidak dapat dibaca lewat connector. Inventaris SELECT menunjukkan PostgreSQL 17.12, FK Cuti 0083 tervalidasi, ledger Drizzle kosong, ledger fitur dan tabel rollout belum ada. Skema expand 0084–0093 belum siap untuk deployment. History window project enam jam; recovery point, backup/restore, RBAC dan kompatibilitas expand production tetap perlu ditutup sebelum merge.
- UAT PO 13 Desember 2026 WIB pada alias staging menunjukkan toast Clock Out berhasil, status Absensi Selesai, dan ringkasan kehadiran WFH. Bukti UI ini diterima untuk Clock Out reguler WFH. Penugasan, koreksi, Smart Validation, banner PWA fisik, tab lama sesudah redeploy, dan rollback B1-D2 memerlukan bukti atau keputusan eksplisit atas risiko yang tersisa.

#### B1 — Snapshot production dan uji restore terisolasi

PO menyetujui backup dan verifikasi restore. Neon Console membuat satu snapshot pada 13 Desember 2026 pukul 22.12 WIB (capture 1,19 detik) dari branch production `arka-dev`. Multi-step restore berhasil pada branch terisolasi `br-proud-meadow-ao7dl3rw` pukul 22.12.29 WIB. Metadata restore menunjuk titik 22.05.51 WIB dan LSN `0/C8AD6E8`. Branch production sumber tetap terdaftar dengan ID semula. Tidak ada finalize, pengalihan aplikasi, perubahan skema atau migrasi.

SELECT agregat pada sumber dan target restore cocok untuk database, jumlah tabel public, ledger Drizzle, absensi, Cuti dan akun, serta FK Cuti 0083 tervalidasi. Verifikasi ini membuktikan keterbacaan salinan dan kecocokan kontrol agregat. Ukur kembali usia titik pemulihan terhadap jendela deployment dan target kehilangan data saat cutover. Snapshot dan branch restore dipertahankan. Persetujuan migrasi dan merge tetap terpisah.
