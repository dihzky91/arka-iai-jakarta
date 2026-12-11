# C1-REVIEW — Technical review dan handoff remediation

| Item | Hasil |
| --- | --- |
| Reviewer | Codex |
| Implementation owner | DeepSeek |
| Reviewed SHA | `8d955d1ccf71af2c0038d7b5585d311b05affc6f` pada `feat/attendance-simplification-c1` |
| Base | `18bfa053737b14311c71d67e4841a763f120da43` pada `refactor/attendance-simplification` |
| Handoff ancestor | `ee2b1b28943900f2cdf505f5864fe620452f9287` |
| Verdict | **FAIL / REMEDIATION REQUIRED** |
| Kesiapan C2 | **BLOCKED** sampai remediation C1 lulus re-review Codex |

Smart Validation grup efektif hari ini terkonfirmasi sebagai acceptance blocker AC-02. Probe konkuren juga mereproduksi deadlock PostgreSQL `40P01` antara writer clock-out dan edit jadwal. Resolver tunggal dan golden parity 780 pasangan lulus pada fixture lokal. Riwayat checkout dan kewajiban historis belum memenuhi kontrak. DeepSeek mengerjakan remediation pada branch implementasi dan Codex meninjau hasilnya sebelum integrasi. [Handoff](C1_HANDOFF.md) · [Keputusan](../DECISION_LOG.md) · [Kriteria](../ACCEPTANCE_CRITERIA.md)

## Temuan dan remediation

Referensi file dan nomor baris di bawah menunjuk SHA yang ditinjau.

### C1-01 — High, acceptance blocker: Smart Validation tingkat grup

- `attendance-management.ts:1003` masih memakai publish draft. Pemeriksaan versi published pada tanggal sama menolak penggantian sebelum mutasi. Baris 1155–1198 memilih anggota sekali, mengunci tanggal awal, menolak jika ada snapshot pada atau setelah tanggal efektif, lalu memakai `validateShiftWindowNotOpen`. `attendance-schedule.ts:174` menetapkan paling cepat besok WIB. Probe memanggil action publish dengan draft valid tujuh hari ISO dan tanggal efektif hari ini. Action menolak dengan pesan “paling cepat besok WIB”.
- Shift version baru immutable dan harus dipasang lewat versi grup atau roster. Jalur roster publish masih menolak snapshot dan window terbuka (sekitar 1782–1986). Assign/end membership (1248, 1426) serta upsert/delete group holiday (2159, 2288) juga memakai guard future/window/snapshot. Preview/commit baru di 2403/2429 melayani override individu.
- **C1-R01, DeepSeek.** Lengkapi preview dan commit group version/assignment serta jalur membership dan group holiday yang mengubah jadwal efektif. Dukungan langsung berlaku untuk sekarang, besok dan tanggal pilihan. Jadikan publish hari yang sama atomik dengan supersede versi lama, pertahankan FK histori, dan jaga satu published per tanggal. Cakup perubahan roster published yang dipertahankan dan pastikan draft tetap di luar resolusi. Gunakan affected set server-side, termasuk sesi terbuka dan tetangga overnight. Preview menampilkan old/new dan kasus akhir ≤ clock-in. Commit memeriksa otorisasi, token, alasan, versi dan dampak ulang setelah lock, lalu menyimpan satu mutasi atomik beserta audit. Tidak ada perpindahan kebutuhan ini ke C2. Uji grup multianggota sebelum masuk, saat sesi terbuka dan setelah selesai, snapshot historis, konfirmasi ulang, serta perubahan anggota di sela preview/commit.

### C1-02 — High, acceptance blocker: fakta historis, checkout dan leave

- `hydrateFromSnapshotRow` di `attendance-schedule.ts:473` memakai `ends_at` awal. `evaluateScheduleDay:737` menghitung leave saat ini di atas snapshot, lalu mengubah `obligation`, `leave`, dan `requiredIntervals`. Probe sesi selesai menunjukkan override off menahan jadwal snapshot awal, sedangkan izin lokal yang ditambahkan kemudian mengubah `required` menjadi `none`. Ekspektasi checkout final 14.00 WIB yang sudah disimpan tidak tersedia di output yang masih menunjukkan akhir jadwal awal 16.00 WIB.
- `absensi-clock.ts:1212` masih memakai jadwal snapshot untuk validasi/window clock-out. Lookup live di 1356 hanya digunakan saat menulis ekspektasi final. `attendance-schedule-override.ts:279` mengambil fakta ARKA saja, sedangkan penutupan clock memakai per sisi approved correction → ARKA → manual. Jalur preview dapat melewatkan sesi yang diakui clock atau memperlakukan sesi selesai sebagai terbuka ketika penutupannya berasal dari sumber lain.
- **C1-R02, DeepSeek.** Proyeksikan ekspektasi pulang live untuk sesi terbuka dan ekspektasi beku untuk sesi selesai. Bedakan marker finalisasi dengan expected null dari sesi historis tanpa marker yang memakai fallback snapshot. Pertahankan fakta masuk, jam asli, toleransi dan terlambat. Sajikan overlay koreksi beserta provenance serta leave terkini terpisah dari penilaian historis. Gunakan bukti per sisi yang konsisten dengan writer, dengan fakta raw tetap bisa diaudit. Uji perubahan jadwal, izin, cuti approved, dan overlay setelah sesi selesai, termasuk legacy/snapshot tanpa marker, final null, dan sesi terbuka yang jadwalnya berubah. Jika histori obligation membutuhkan kolom baru, ajukan kontrak ke Codex.

### C1-03 — High, acceptance blocker: cakupan transaksi dan writer race

- Commit override mengunci row user ascending lalu advisory lock urut tanggal/ID untuk target dan tetangga, menghitung ulang fingerprint dan overlap, serta memakai transaksi tunggal untuk mutasi, audit dan reminder dirty scope. Kegagalan audit dan paired replacement lulus pada fixture. Clock-out menggunakan predikat `checkout_finalized_at IS NULL` dalam transaksi yang sama dengan write fakta dan audit.
- Group publish dan holiday mengambil daftar anggota sebelum day lock dan tidak menghitung ulang affected set. Membership memakai row user/day lock pada tanggal batas, tanpa protokol seragam dengan writer grup. Clock-in/out memilih `ctx.workDate` **sebelum** day lock (sekitar 848–866 dan 1207–1216). Setelah lock, action membaca jadwal tanggal terpilih tanpa memilih ulang konteks. Interleaving pada kandidat shift overnight bisa meninggalkan target tanggal stale.
- Tes C1 yang berjudul clock/edit kedua urutan (`c1-attendance-postgres.test.ts:423`) memasukkan fakta lewat SQL secara berurutan. Bagian konkuren memakai pemegang lock sintetis dan writer override. Bukti tersebut memverifikasi primitive dan serialisasi override, dengan cakupan terbatas terhadap writer clock/grup.
- Probe Codex menjalankan `clockIn` untuk membuat sesi WFH, lalu mengantrekan `clockOut` dan `commitScheduleOverrideInTx` pada dua koneksi writer dengan koneksi kontrol sebagai barrier advisory lock. Saat barrier dilepas, PostgreSQL melaporkan writer override menunggu advisory lock hari kerja dan writer clock menunggu transaksi override. Urutan ini konsisten dengan `FOR UPDATE` pada `users` oleh override dan pemeriksaan FK ke `users` pada penulisan audit clock di bawah day lock. Drizzle membungkus `40P01` pada `cause`. Handler di `attendance-management.ts:2454` memeriksa `error.code` tingkat atas, sehingga konflik ini bisa keluar sebagai error generik.
- **C1-R03, DeepSeek.** Selaraskan protokol lock grup/membership/day dan revalidasi affected set. Analisis juga lock implisit dari FK pada audit dan insert kehadiran. Pilih ulang konteks clock setelah lock dan lakukan retry terbatas jika tanggal kerja berubah. Gunakan error contract retry untuk timeout/serialization/deadlock, termasuk SQLSTATE yang dibungkus driver. Buktikan pada dua sesi dengan writer aplikasi nyata dan barrier deterministik. Cakup clock-in dan clock-out versus edit kedua urutan, dua edit bersamaan, membership versus publish/holiday, replacement atomic, overlap overnight, rollback audit, finalisasi sekali dan retry selama/selepas lock. Tolak stale preview tanpa mutasi maupun audit commit.

### C1-04 — Medium, integritas preview dan kontrak action

- Action publik memanggil `requireExplicitCapability("absensi:manage")`. Token memakai HMAC SHA-256, perbandingan constant-time, actor binding, TTL, canonical intent dan pasangan target. Probe signature tertukar, actor lain, perubahan user/date, konfirmasi non-boolean dan alasan kosong ditolak. Replay perubahan off biasa menjadi stale setelah write. AF-06/AF-07 tidak berubah di diff dan suite A2/B1 lulus.
- `attendance-schedule-override.ts:120` memiliki fallback secret konstan. `verifyPreviewToken:739` menerima suffix ekstra dan hanya memeriksa `v` setelah parse. Probe menerima token sah dengan segmen ekstra. Fingerprint sekitar 438 membaca proyeksi before untuk pasangan target, padahal after dapat menyingkap basis yang sebelumnya tertutup override. History libur, overlay koreksi dan fakta manual relevan dapat luput. Sebagian data di luar tanggal ikut fingerprint dan dapat memicu stale palsu. Revert no-op tanpa perubahan basis tidak memiliki jaminan replay dari fingerprint saja.
- **C1-R04, DeepSeek.** Fail closed saat signing secret aplikasi tidak tersedia dan validasi bentuk token/claim secara ketat. Ikat fingerprint ke dampak before/after yang benar-benar ditampilkan, bukti sesi, history relevan serta dependensi overlap. Tetapkan idempotensi replay/no-op agar audit tidak diduplikasi. Batasi dan sanitasi error/log sesuai A2. Selaraskan bentuk action dengan kontrak handoff (`success:false` plus code), atau ajukan klarifikasi DTO ke Codex sebelum consumer baru. Tambahkan tes action-level unauthorized, token malformed/stale/expired/no-op, perubahan cuti/roster/override dan audit tanpa token atau lokasi.

### C1-05 — Medium, cakupan precedence dan efisiensi di luar fixture

- Single dan batch memakai `loadResolverData` lalu `evaluateScheduleDay`. Tanggal kanonik disaring di boundary. Evaluasi menangani published group dan roster, fixed weekdays, shared/group holiday, override, partial leave dan shift overnight. Golden lulus 780 pasangan di fixture fixed, termasuk off dan overnight, serta assertion batch ≤18 panggilan SELECT. Pembacaan set-based pada batch menghindari query per pasangan.
- `pickMembership:692` memilih membership terbaru saat overlap alih-alih melaporkan konflik eksplisit. Cabang legacy atau missing published group sekitar 755–778 meneruskan `false` untuk approved full-day leave. Ini membuat metadata leave berbeda lintas cohort walau missing schedule sendiri menahan kewajiban. Cakup kasus ini dan error semantics pada tes resolver.
- Group version loader sekitar 1108 memilih seluruh histori published sampai max date. Loader lokasi dan fixed day mengikuti semua versi itu. Fingerprint sekitar 474–572 memuat seluruh histori membership/versi dan seluruh cuti approved user, dengan sorting. Batch user/date tanpa batas eksplisit mengalikan cardinality output. Anggaran jumlah SELECT mengukur round-trip, sedangkan volume rows/bytes dan CPU tetap dapat tumbuh.
- **C1-R05, DeepSeek.** Kembalikan konflik overlap eksplisit dan pertahankan leave approved sesuai kontrak untuk seluruh state. Batasi preload ke versi efektif pada awal range ditambah transisi dalam range, batasi fingerprint ke basis yang berpengaruh, dan ukur query count sekaligus rows/plan pada fixture histori panjang. Untuk rentang besar, pertahankan kontrak caller dengan pagination/chunking atau batas yang disetujui Codex.

## Database dan hasil verifikasi

`EXPLAIN (COSTS OFF)` pada PostgreSQL 18.1 disposable menunjukkan backward scan indeks partial published untuk lookup versi grup, indeks tanggal/user untuk override, dan `idx_cuti_status` dengan filter user/rentang untuk approved leave. Query merupakan bentuk representatif untuk tiap relation. Volume fixture kecil belum memberi bukti plan live, anggaran CU, atau bound histori. C1 mengubah 16 file dalam scope, termasuk satu perubahan clock pada split finalisasi untuk review. SHA handoff dan base adalah ancestor. Tidak ada perubahan schema, SQL, lifecycle fixture, auth/RBAC core, UI atau worker.

Validasi Node 24.13.0 dengan PostgreSQL 18.1 loopback. Proses build dan tes memakai binding sintetis, tanpa env file lokal selain template yang tidak dimuat dan tanpa provider keluar. B1 tes di bawah menggunakan fixture PostgreSQL lokal, terpisah dari rehearsal Neon.

| Command pada checkout C1 | Exit | Lulus | Gagal | Skip | Hasil |
| --- | --- | --- | --- | --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | — | — | — | Typecheck lulus |
| `node node_modules/eslint/bin/eslint.js .` | 0 | — | — | — | 0 error, 12 warning |
| `vitest run` dengan kedua fixture aktif | 1 | 605 | 1 | 0 | Windows EPERM pada pembersihan direktori cluster setelah tes override. Server sudah berhenti. |
| `vitest run src/__tests__/server/b1-attendance-postgres.test.ts src/__tests__/server/c1-attendance-postgres.test.ts --no-file-parallelism` | 0 | 16 | 0 | 0 | B1 11 + C1 5, termasuk golden 780 dan batas SELECT. |
| `vitest run` dengan probe Codex sementara | 1 | 1 | 1 | 0 | Probe grup, histori sesudah override/izin/cuti dan token lulus. Assertion bahwa edit konkuren akan stale gagal karena `40P01`, disertai satu rejection terlambat ditangani pada probe. |
| `vitest run` dengan probe reproduksi `40P01` dan rejection ditunggu | 0 | 2 | 0 | 0 | Deadlock terulang pada edit. Clock-out yang menang memfinalisasi expected 16.00 WIB dan jam finalisasi 15.00 WIB. Percobaan clock-out kedua ditolak. Hasil lulus berarti reproduksi temuan berhasil. |
| `node node_modules/next/dist/bin/next build` | 0 | — | — | — | Build sintetis sukses dengan satu warning tracing Turbopack. |
| `git diff --check 18bfa05 8d955d1` | 0 | — | — | — | Lulus. |

## Acceptance dan batas integrasi

| Gate | Disposisi |
| --- | --- |
| AC-01 | Parsial. Default, fixed, override, replacement dan overnight fixture lulus. Membership konflik dan group-effective writer masih terbuka. |
| AC-02 | Gagal. C1-01, C1-02 dan C1-03 menghalangi acceptance. |
| AC-07, bagian resolver | Parsial. Partial interval ada. Riwayat leave, kewajiban dan kontrak live harus dikoreksi. Scheduler tetap unit berikutnya. |
| AC-09, bagian parity dan akses | Golden 780 serta B1/A2 lulus pada fixture. Recheck parity setelah remediation dan perluas variasi snapshot/roster/libur/leave. |

DeepSeek memegang resolver, helper Smart Validation, action management, validator, seed dan tes pada `feat/attendance-simplification-c1`. Integrasi lock dan snapshot di `absensi-clock.ts` memerlukan review Codex. Codex memegang schema, migration dan harness lifecycle. Kirim commit remediation, daftar file, hasil pengujian 11 B1 + 5 C1 dan regresi baru, query plan lokal, bukti concurrency, serta isu kontrak tersisa untuk re-review. Ajukan perubahan arsitektur atau scope ke Codex sebelum bagian terkait dilanjutkan.

C1 tetap terbuka dengan verdict di atas, integrasi C1 dan kesiapan C2 tertahan. B1 tetap terbuka untuk binding/inventaris live, RBAC/konsumen, Usage dan review. B1-D2 adalah gate rilis wajib sebelum merge ke main atau deployment. [Laporan B1](B1_FINAL_REPORT.md)
