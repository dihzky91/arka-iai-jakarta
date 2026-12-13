# C1 — Re-review remediasi

12 Desember 2026 WIB. Codex meninjau SHA `3fa8823294eaae9669b3221168f963779ef44384` pada `feat/attendance-simplification-c1` terhadap review `64f8369`. Kedua branch bertemu di baseline `18bfa05`. Verdict **FAIL / REMEDIATION REQUIRED**. C1 tetap terbuka dan C2 tertahan. [Review awal](C1_REVIEW.md)

## R01 — High, belum lulus

UI existing masih memanggil action berikut. Semua nomor baris menunjuk tree SHA yang ditinjau.

| Workflow | Panggilan UI dan action | Smart Validation | Efektif hari ini WIB |
| --- | --- | --- | --- |
| Tambah/ubah libur grup | `AttendanceManagement.tsx:538` → `attendance-management.ts:2235` `upsertAttendanceGroupHoliday` | Guard lama, termasuk snapshot/window. | Ditolak oleh `validateFutureEffectiveDate` di 2246. |
| Hapus libur grup | `AttendanceManagement.tsx:556` → `attendance-management.ts:2364` `deleteAttendanceGroupHoliday` | Guard lama, termasuk snapshot/window. | Ditolak di 2372. |
| Tetapkan keanggotaan | `AttendanceManagement.tsx:440` → `attendance-management.ts:1324` `assignAttendanceGroupMembership` | Guard lama, termasuk snapshot/window. | Ditolak di 1335. |
| Akhiri keanggotaan | `AttendanceManagement.tsx:460` → `attendance-management.ts:1502` `endAttendanceGroupMembership` | Guard lama, termasuk snapshot/window. | `effectiveTo` hari ini ditolak di 1510. |
| Publish roster | `AttendanceManagement.tsx:515` → `attendance-management.ts:1858` `publishAttendanceRoster` | Dry run/writer existing dengan daftar konflik, snapshot dan cutoff lama. Save draft juga memakai cutoff di 1766. | Draft hari ini masuk konflik snapshot atau `validateShiftWindowNotOpen` di 2057. |

`previewAttendanceGroupChange`/ `commitAttendanceGroupChange` (1132/1172) menyediakan engine alternatif, sedangkan workflow existing di tabel masih menempuh jalur lama. `publishAttendanceGroupVersion` (1309) sudah memakai engine dan tes PG membuktikan publish hari ini, penggantian versi pada tanggal sama dan confirmation flow via action baru.

**Versi superseded harus menjadi state terminal terpisah.** `buildGroupVersionPublishPlan` menurunkan versi yang digantikan ke `draft` (sekitar 270) dan mempertahankan `publishedAt`. Publish biasa dapat mengambil dan mempromosikan row tersebut lagi, sedangkan `saveAttendanceGroupVersionDraft` hanya menolak `state='published'` (928), sehingga versi lama beserta fixed days/lokasinya juga bisa ditulis ulang. FK snapshot yang tetap menunjuk ID lama belum menjamin immutability. CHECK 0085 memang hanya menerima draft/published. Codex menetapkan `superseded` eksplisit sesuai handoff dan memegang perubahan CHECK additive pada migrasi baru. DeepSeek tidak mengedit schema/SQL sendiri.

**Perbaikan DeepSeek.** Arahkan kelima action existing ke engine dan jaga payload sukses/error serta mode dry run yang dipakai caller. Untuk draft roster hari ini, pisahkan validasi penyimpanan draft dari aturan publish, sambil mempertahankan kontrol akses dan validasi data. Simpan token, dampak, dan alasan konfirmasi eksplisit di boundary yang dipakai caller. Jangan mengizinkan `confirmed=true` pada auto-commit tanpa token valid dan alasan pengguna. `publishAttendanceGroupVersion` saat ini meneruskan `previewToken` ke `runGroupChangeAutoCommit` (1216/1322), tetapi helper menandatangani preview baru dan dapat langsung memakai flag confirmed. Uji jalur biasa untuk hari ini dan sesi terbuka, termasuk stale/invalid token dan rollback audit. Jaga publish saat grup kosong, validasi roster per tanggal draft (planner sekarang memeriksa anggota pada `fromDate`), dan pertahankan histori roster yang sudah direferensikan.

Gunakan `draft → published → superseded`. Batasi save/publish ke draft yang belum pernah terbit. Lakukan perpindahan versi atomik dan pertahankan `published_at`, FK, lokasi dan weekday historis. Uji versi lama tak bisa diedit atau dipublish ulang melalui action existing ataupun action engine. Tangani grup tanpa anggota dan jadwal berdurasi lebih dari tanggal efektif ±1. No-op harus membandingkan mutasi persisten yang diminta, termasuk saat tidak ada pasangan yang dapat diproyeksikan.

## Acceptance R02–R05

| Item | Putusan | Bukti dan tugas DeepSeek |
| --- | --- | --- |
| R02 — Riwayat | Parsial | DTO memisahkan frozen/live checkout, final null vs fallback, dan current leave. Unit regresi lulus. Selector awal clock masih menyaring sesi kemarin dengan `yesterdaySchedule.clockOutWindowEnd` dari snapshot (`absensi-clock.ts:404`) sebelum cabang window live. Uji overnight yang diperpanjang melewati cutoff lama dan sesi yang berubah off. Selaraskan proyeksi `currentRequiredIntervals` pada snapshot completed dengan leave terkini yang ditampilkan, atau dokumentasikan definisi dan buat field eksplisit. |
| R03 — Konkurensi | Parsial | Dua tes writer clock/override lulus. `FOR NO KEY UPDATE` mengatasi konflik FK key-share dan helper menangani SQLSTATE melalui `cause`. Plan grup dibangun sebelum group/user lock. `commitScheduleChangeInTx` (821–843) menghitung ulang fingerprint atas plan lama, tanpa menghitung ulang affected set dan kandidat write. Rebuild setelah lock group, bandingkan anggota dan dependensi, lalu ambil user/day lock urut. Jika set berubah atau butuh lock baru, abort dan retry dari transaksi baru atau minta preview ulang. Tambahkan race membership vs group/holiday/roster, dua editor, rollback audit grup dan pergeseran work date overnight dengan kedua urutan akuisisi. |
| R04 — Integritas preview | Belum lulus | HMAC fail-closed, validasi framing dan DTO `success` membaik. Wrapper publish biasa mengabaikan token yang diterima dan membuat token baru saat confirmed. Sambungkan commit konfirmasi ke token asli, wajibkan alasan pengguna, uji intent/fingerprint yang berubah, dan bedakan no-op persisten dari kesamaan proyeksi. |
| R05 — Resolver dan efisiensi | Parsial | Konflik membership dan approved leave legacy membaik, golden 780 dan batas SELECT lulus. Plan histori panjang menunjukkan bounded output dengan scan histori yang masih linear dan subquery berulang. Gunakan baseline satu lookup per grup, ditambah range transisi yang bisa memakai index. Batasi preload fingerprint historis dan pertahankan perilaku pemanggil saat chunking diperlukan. |

## PostgreSQL lokal

Node 24.13.0, PostgreSQL 18.1 loopback, data sintetis. `vitest run` terhadap lima file B1 attendance, C1 attendance, concurrency, group-change dan schedule-resolver lulus **36/36, exit 0, 0 skip**. Rinciannya B1 PG **11/11**, C1 PG **10/10**, resolver **15/15**. Golden 780 dan batas batch ≤18 SELECT termasuk di atas.

Dua probe review sementara lulus, exit 0, 0 skip, dengan assertion yang mereproduksi perilaku bermasalah. Holiday upsert dan membership assign menolak hari ini. Publish biasa menerima `confirmed=true` bersama token invalid dan tanpa alasan pengguna setelah preview menyatakan konfirmasi diperlukan. Setelah versi lama dipindah ke draft, panggilan publish biasa atas ID yang sama mengembalikannya ke published. Probe race menahan group row lock, menyisipkan membership dan sesi sintetis di transaksi kontrol, lalu melepas lock saat commit action sudah menunggu. Versi baru tetap diterbitkan dan berlaku bagi anggota yang baru masuk, walaupun anggota dan sesinya tidak ada di preview. Barrier menyisipkan data lewat SQL. Bukti race antar dua action existing membership dan publish masih harus diserahkan DeepSeek.

`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` pada query versi yang setara dengan `attendance-schedule.ts:1365`, dengan 10.000 versi historis, satu baseline dan satu transisi dalam fixture, mengembalikan dua baris. Outer sequential scan membuang 10.000 baris. Subplan correlated `MAX(effective_from)` menjalankan 10.001 pencarian indeks partial, dengan 30.176 shared buffer hits pada plan. Jumlah baris yang dikembalikan ke aplikasi turun, tetapi kerja database masih tumbuh seiring histori. Hasil ini lokal dan tidak mengukur CU Neon.

B1 tetap terbuka. B1-D2 tetap mandatory release gate dan production tetap NOT READY. Review ini berjalan pada branch integrasi sebagai dokumentasi. [Keputusan](../DECISION_LOG.md)
