> **Rekam review historis.** Keputusan dan alokasi yang berlaku ada di [Decision Log](../DECISION_LOG.md), [matriks resolusi](../REVIEW_RESOLUTION_MATRIX.md) dan [Implementation Tasks](../IMPLEMENTATION_TASKS.md).

# Architecture Findings

Baseline: `refactor/attendance-simplification` @ `dd39c63`, pembanding `origin/main` @ `91ab621`. Referensi baris berlaku untuk HEAD kecuali disebut lain. Label **[pre-existing]** berarti perilaku sama juga ada di `origin/main`.

Severity: **Critical** = dapat mematahkan production atau integritas data lintas modul. **High** = melanggar keputusan PO atau keamanan/privasi. **Medium** = bug fungsional atau risiko pemeliharaan signifikan. **Low** = kualitas atau kebersihan.

| ID | Severity | Judul |
| --- | --- | --- |
| [AF-01](#af-01) | Critical | Producer notifikasi semua modul bergantung pada schema baru tanpa flag |
| [AF-02](#af-02) | High | Model freeze snapshot bertentangan dengan PO-03 |
| [AF-03](#af-03) | High | Jalur managed menolak absensi di luar jadwal (PO-01) |
| [AF-04](#af-04) | High | Mode kerja per hari, tanpa akurasi dan penanda verifikasi lokasi (PO-04) |
| [AF-05](#af-05) | High | Reminder pre-in −5 menit, bukan −15 (PO-07) |
| [AF-06](#af-06) | High | Data absensi pegawai lain terbaca oleh pemegang `absensi:view` [pre-existing] |
| [AF-07](#af-07) | High | Role staff default dapat mengubah geofence legacy [pre-existing] |
| [AF-08](#af-08) | Medium | Projection reminder: bug reaktivasi dan biaya invalidasi |
| [AF-09](#af-09) | Medium | Approver tidak dapat menolak koreksi yang basisnya berubah |
| [AF-10](#af-10) | Medium | Celah alur approver koreksi |
| [AF-11](#af-11) | Medium | Dua permukaan admin lokasi, hard delete gagal FK |
| [AF-12](#af-12) | Medium | Scheduler belum ada, penghematan CU bergantung cadence |
| [AF-13](#af-13) | Medium | Integrasi main: konflik `cuti.ts`, 0083, 0086 tidak re-runnable |
| [AF-14](#af-14) | Medium | Default jadwal BR-01 tidak ada di kode |
| [AF-15](#af-15) | Medium | Resolver duplikat, roster per-grup, tanpa override individu |
| [AF-16](#af-16) | Low | Invariant satu grup hanya di aplikasi |
| [AF-17](#af-17) | Low | Koordinat GPS basi dan sumber lokasi klien ≠ server |
| [AF-18](#af-18) | Low | Geocoding legacy klien tanpa debounce, atribusi tile kurang |
| [AF-19](#af-19) | Low | Inbox reminder basi, tanpa retensi event/delivery |
| [AF-20](#af-20) | Low | Flag rollout koreksi tidak dibaca, window tidak dicek saat keputusan |
| [AF-21](#af-21) | Medium | UI absensi: dark mode, error tampil sebagai kosong, Kelola monolitik |
| [AF-22](#af-22) | Low | Drift dokumentasi Codex terhadap source dan PO |

---

<a id="af-01"></a>
## AF-01 — Producer notifikasi semua modul bergantung pada schema baru tanpa flag

**Severity:** Critical

**Bukti.**
- Rewrite producer ke emit transaksional dengan event key menyentuh Cuti, Penugasan, saldoCuti, Disposisi, Surat Keluar/Masuk, Pengumuman, Chat internal, Project, Jadwal Ujian (6 file), Honorarium, Holidays, Pegawai (`git diff --stat 8dc509b HEAD -- src`).
- Emit menulis `notification_events` (0084) di dalam transaksi modul: [notifications.ts:128](../../../../src/server/lib/notifications.ts#L128), [notifications.ts:185](../../../../src/server/lib/notifications.ts#L185).
- Drizzle schema memetakan kolom dari 0087/0089 dan 0085: [schema.ts:888-895](../../../../src/server/db/schema.ts#L888), [schema.ts:3037](../../../../src/server/db/schema.ts#L3037).
- Flag `notification_push` hanya membatasi push. In-app tidak dibatasi flag ([notifications.ts:208](../../../../src/server/lib/notifications.ts#L208), [:429](../../../../src/server/lib/notifications.ts#L429)).
- Auto-deploy hanya `main` ([vercel.json](../../../../vercel.json)). Migrasi 0060+ dijalankan manual dan tidak ada di journal Drizzle.

**Dampak bisnis.** Jika kode di-merge ke `main` sebelum 0084–0089 diterapkan di production, submit/approve Cuti, pesan Chat, disposisi, dan alur lain yang memanggil producer akan gagal di dalam transaksi. Kegagalan bersifat lintas modul, bukan hanya absensi.

**Dampak teknis.** Tidak ada jalur rollback kode yang aman tanpa juga mempertahankan schema. Kolom yang dipetakan Drizzle tetapi belum ada di DB menyebabkan error pada `SELECT` penuh tabel terkait (`absensi_karyawan`, `notification_preferences`).

**Resolusi.**
1. Jadikan "0084–0089 terverifikasi di production" gate eksplisit sebelum merge apa pun ke `main` (G-02).
2. Alternatif bila pemilik ingin rilis bertahap: kirim migrasi aditif lebih dulu melalui prosedur DATA_MIGRATION, verifikasi checksum ledger, baru merge kode.
3. Tambahkan smoke test pasca-deploy: satu emit per producer utama pada akun sintetis.

**Trade-off.** Migrasi production lebih awal berarti tabel absensi baru ada sebelum dipakai. Ini aman karena semua aditif, flag rollout `off` secara default (0084 seed).

**Acceptance criteria.**
- Runbook deploy mencantumkan urutan migrasi → verifikasi → merge, ditandatangani pemilik.
- Smoke test Cuti submit/approve, Chat kirim, Disposisi buat lulus di staging dengan schema production-equivalent.
- `SELECT` pada `absensi_karyawan` dan `notification_preferences` sukses setelah deploy.

---

<a id="af-02"></a>
## AF-02 — Model freeze snapshot bertentangan dengan PO-03

**Severity:** High

**Bukti.**
- Guard edit: `validateFutureEffectiveDate` menolak tanggal sebelum besok WIB dan tanggal yang window clock-in-nya (mulai shift −4 jam) sudah terbuka: [attendance-schedule.ts:140-159](../../../../src/server/lib/attendance-schedule.ts#L140). Dipakai di semua mutasi jadwal, misalnya assign/end membership, publish versi grup, roster, libur grup ([attendance-management.ts:1184](../../../../src/server/actions/attendance-management.ts#L1184), [:1245](../../../../src/server/actions/attendance-management.ts#L1245), [:1967](../../../../src/server/actions/attendance-management.ts#L1967), [:2156](../../../../src/server/actions/attendance-management.ts#L2156)).
- Mutasi juga ditolak bila ada snapshot pada/after tanggal efektif ([attendance-management.ts:1159-1174](../../../../src/server/actions/attendance-management.ts#L1159)).
- Snapshot selalu menang saat resolusi: [attendance-schedule.ts:476-489](../../../../src/server/lib/attendance-schedule.ts#L476). Snapshot menyimpan `starts_at`, `ends_at` dan payload ([:750-793](../../../../src/server/lib/attendance-schedule.ts#L750)). Window clock-out = `ends_at + 8 jam` ([:370-372](../../../../src/server/lib/attendance-schedule.ts#L370)).
- Snapshot dibuat di empat tempat: clock-in ([absensi-clock.ts:991](../../../../src/server/actions/absensi-clock.ts#L991)), evaluator reminder saat tahap due ([attendance-reminders.ts:686-692](../../../../src/server/lib/attendance-reminders.ts#L686)), submit dan keputusan koreksi ([attendance-correction.ts:281](../../../../src/server/actions/attendance-correction.ts#L281), [:611](../../../../src/server/actions/attendance-correction.ts#L611)).

**Dampak bisnis.** Admin tidak dapat mengubah jadwal hari ini. Bahkan sebelum pegawai clock-in, reminder pre-in sudah membekukan hari tersebut. Ini langsung bertentangan dengan PO-03 (berlaku sekarang, pulang sesi terbuka dapat berubah).

**Dampak teknis.** Audit Codex menyebut guard "menolak tanggal/window tertentu" dan "freeze memengaruhi jadwal pulang". Kenyataannya aturan ini menyeluruh dan ditegakkan di tiga lapisan: guard mutasi, keberadaan snapshot dan prioritas snapshot di resolver. Melonggarkan guard saja tidak cukup.

**Resolusi.** Pisahkan snapshot menjadi dua bagian:
1. **Fakta masuk (immutable saat clock-in):** shift/versi grup yang berlaku, `starts_at`, keterlambatan, lokasi kebijakan. Dibuat hanya oleh clock-in, atau oleh keputusan koreksi untuk tanggal yang belum punya snapshot.
2. **Ekspektasi pulang (live sampai clock-out):** dibaca dari jadwal efektif saat ini selama sesi terbuka. Dibekukan ke kolom `final_ends_at` pada clock-out.
3. Evaluator reminder **tidak** membuat snapshot.
4. Guard edit: izinkan efektif hari ini. Sesi selesai tidak berubah (snapshot final). Sesi terbuka hanya mengubah ekspektasi pulang. Penilaian masuk tetap.
5. Serialisasi edit dan clock memakai `acquireAttendanceDayLock` yang sudah ada, dengan urutan lock konsisten (userId, workDate ascending) untuk edit massal.

**Trade-off.** Kehilangan jaminan "satu jadwal per work date tidak pernah berubah" dari D-05. Sebagai gantinya, histori perubahan pulang wajib diaudit. Rekap untuk sesi terbuka bisa berubah sampai clock-out.

**Acceptance criteria.**
- Edit jadwal efektif hari ini sebelum clock-in: clock-in memakai jadwal baru.
- Edit setelah clock-in: keterlambatan masuk tidak berubah, jam pulang efektif berubah, audit mencatat nilai lama/baru.
- Edit setelah clock-out: rekap tidak berubah.
- Jam pulang baru sudah lewat: clock-out tetap diterima.
- Uji Postgres nyata: edit dan clock-out paralel menghasilkan satu urutan yang konsisten, tanpa deadlock pada edit massal 13 pegawai.
- Evaluator reminder tidak menulis ke `attendance_day_snapshots`.

---

<a id="af-03"></a>
## AF-03 — Jalur managed menolak absensi di luar jadwal

**Severity:** High

**Bukti.**
- Clock-in managed pada hari off, libur atau roster kosong ditolak: [absensi-clock.ts:928-938](../../../../src/server/actions/absensi-clock.ts#L928). `unresolved_roster` memblokir clock ([:658-665](../../../../src/server/actions/absensi-clock.ts#L658)).
- Jalur legacy mengizinkan clock setiap hari ([absensi-clock.ts:1128-1134](../../../../src/server/actions/absensi-clock.ts#L1128)).
- Keputusan lama D-05 ("managed cohort hanya clock pada hari terjadwal", [PROGRESS lama:114](../../attendance-notifications/PROGRESS.md)) kini digantikan PO-01.
- Codex masih mencatat off-day sebagai keputusan terbuka (SS-04 di [DECISION_LOG](../DECISION_LOG.md)).

**Dampak bisnis.** Pegawai yang ditugaskan di akhir pekan atau hari libur tidak dapat mencatat kehadiran setelah cutover ke managed. Ini regresi dibanding perilaku legacy.

**Dampak teknis.** Tidak ada penanda "di luar jadwal" di schema. Window clock-out bergantung pada `ends_at` shift, yang tidak ada untuk hari off.

**Resolusi.**
- Hari off/libur: clock-in diterima dengan `outside_schedule = true`. Tidak ada penilaian keterlambatan.
- Window clock-out untuk sesi di luar jadwal: maksimum 16 jam setelah clock-in, atau sampai 23.59 WIB hari berikutnya, mana yang lebih awal. Angka ini rekomendasi, butuh konfirmasi Codex.
- Reminder tidak dikirim untuk hari off (tidak ada jadwal).
- Tidak mengubah jadwal reguler. Tidak membuat hak lembur.
- Rekap menampilkan "Hadir di luar jadwal" (OD-04).

**Trade-off.** Membuka kemungkinan clock tanpa jadwal yang tidak sah. Mitigasi: geofence WFO tetap berlaku, keterangan wajib untuk WFH/DL, dan laporan menandai sesi di luar jadwal.

**Acceptance criteria.**
- Clock-in Sabtu untuk grup weekday-only berhasil dan bertanda di luar jadwal.
- Clock-in pada hari libur nasional berhasil dan bertanda di luar jadwal.
- Rekap dan hitungan hari kerja tidak berubah karena sesi tersebut.
- Tidak ada reminder untuk tanggal tersebut.

---

<a id="af-04"></a>
## AF-04 — Mode kerja per hari, tanpa akurasi dan penanda verifikasi lokasi

**Severity:** High

**Bukti.**
- Satu kolom `mode_kerja` untuk seluruh hari: [schema.ts:3028](../../../../src/server/db/schema.ts#L3028). Input clock-out tidak menerima mode ([absensi-clock.ts:104-108](../../../../src/server/actions/absensi-clock.ts#L104)) dan memakai mode clock-in ([:1280](../../../../src/server/actions/absensi-clock.ts#L1280)).
- Keterangan wajib (≥3 karakter) untuk WFH/DL hanya saat clock-in: [absensi-clock.ts:904-912](../../../../src/server/actions/absensi-clock.ts#L904).
- Akurasi GPS tidak dibaca klien dan tidak ada kolomnya: [ClockInOutCard.tsx:134-137](../../../../src/components/absensi/ClockInOutCard.tsx#L134), [schema.ts:3029-3034](../../../../src/server/db/schema.ts#L3029).
- GPS gagal → koordinat null. Server menolak hanya bila WFO dan GPS wajib ([absensi-clock.ts:973-980](../../../../src/server/actions/absensi-clock.ts#L973)). Tidak ada flag in/out radius, hanya jarak terdekat ([:969-971](../../../../src/server/actions/absensi-clock.ts#L969)). GPS gagal tidak pernah disimpan sebagai "di luar kantor" (sesuai PO-04), tetapi juga tidak dibedakan dari "tidak dicek".
- Tidak ada keterkaitan absensi ke Penugasan ([attendance-management.ts:1467](../../../../src/server/actions/attendance-management.ts#L1467) hanya teks error). Penugasan memakai satu `tanggal` dan `jam_mulai`/`jam_selesai` teks `HH:mm` ([schema.ts:3841-3844](../../../../src/server/db/schema.ts#L3841)).

**Dampak bisnis.** Pegawai yang masuk WFO lalu pulang dari lokasi dinas tidak dapat dicatat dengan benar (BR-04). Laporan tidak dapat membedakan "lokasi terverifikasi", "GPS gagal" dan "WFH di rumah".

**Dampak teknis.** Menambah kolom per sisi ke `absensi_karyawan` akan menghasilkan ±14 kolom baru di tabel legacy yang juga dibaca rekap raw.

**Resolusi.** Tabel aditif `attendance_clock_sides` (satu baris per absensi per sisi), lihat [SIMPLIFICATION_RECOMMENDATIONS §3](SIMPLIFICATION_RECOMMENDATIONS.md#3-clock-per-sisi-dan-lokasi). Kolom: mode, keterangan, lat/lng, `accuracy_m`, `location_status` (`verified` | `outside_radius` | `unavailable` | `denied` | `not_required`), `matched_location_id`, `distance_m`, `radius_m`, `outside_schedule`, `penugasan_id` nullable. Kolom legacy `lat/lng_masuk/pulang`, `mode_kerja` tetap ditulis (dual-write) agar rekap raw dan rollback tetap jalan.

**Trade-off.** Join tambahan di rekap. Pada skala 13 pegawai biayanya dapat diabaikan. Dual-write menambah kode sementara sampai cleanup.

**Acceptance criteria.**
- Clock-in WFO + clock-out Dinas Luar tersimpan dengan mode, keterangan dan status lokasi masing-masing.
- WFH dengan izin lokasi ditolak tetap tersimpan, `location_status = denied`, keterangan wajib.
- WFO tanpa GPS valid ditolak server dengan pesan jelas.
- Rekap raw lama menampilkan data yang sama seperti sebelum perubahan.

---

<a id="af-05"></a>
## AF-05 — Reminder pre-in −5 menit, bukan −15

**Severity:** High

**Bukti.**
- `REMINDER_IN_BEFORE_OFFSET_MS = 5 * MINUTE_MS`: [attendance-reminder-plan.ts:11](../../../../src/server/lib/attendance-reminder-plan.ts#L11).
- Test mengunci nilai salah: jadwal 09.00 → due 08.55 ([phase4-reminder-timing.test.ts:24-29](../../../../src/__tests__/server/phase4-reminder-timing.test.ts#L24)).
- [RESOURCE_OPTIMIZATION](../RESOURCE_OPTIMIZATION.md) menulis due default 08.45 dan 07.45 tanpa mencatat bahwa kode berbeda.
- Tiga tahap lain dan expiry sesuai PO-07: +30/+5/+30, pre-in expire di jam masuk, lainnya due+10 ([attendance-reminder-plan.ts:12-14](../../../../src/server/lib/attendance-reminder-plan.ts#L12)).

**Dampak bisnis.** Reminder masuk datang 10 menit lebih lambat dari kebijakan. Jendela kirim pre-in hanya 5 menit, sehingga satu tick scheduler yang terlambat membuat reminder hilang.

**Dampak teknis.** Dengan jendela 5 menit, scheduler harus ≤ 2 menit. Dengan −15, jendela menjadi 15 menit dan cadence 5 menit cukup.

**Resolusi.** Ubah konstanta ke 15 menit dan perbarui test, sebagai bagian evaluator baru (atau perbaikan kecil terpisah jika projection masih aktif lebih lama).

**Trade-off.** Tidak ada.

**Acceptance criteria.** Jadwal 09.00–16.00 menghasilkan due 08.45 (expire 09.00), 09.30 (09.40), 16.05 (16.15), 16.30 (16.40). Jadwal weekend 08.00–17.00 menghasilkan 07.45, 08.30, 17.05, 17.30.

---

<a id="af-06"></a>
## AF-06 — Data absensi pegawai lain terbaca oleh pemegang `absensi:view`

**Severity:** High · **[pre-existing]**, sama di `origin/main` (`absensi.ts:26-38`).

**Bukti.**
- `listAbsensiKaryawan` hanya memeriksa `requirePermission("absensi","view")` lalu menerima `userId` apa pun, atau tanpa filter: [absensi.ts:66-74](../../../../src/server/actions/absensi.ts#L66). Endpoint `/api/absensi` memanggilnya ([route.ts:20-27](../../../../src/app/api/absensi/route.ts#L20)).
- `absensi:view` ada pada role default staff, pejabat dan viewer ([capabilities.ts:506](../../../../src/lib/rbac/capabilities.ts#L506), [:565](../../../../src/lib/rbac/capabilities.ts#L565), [:602](../../../../src/lib/rbac/capabilities.ts#L602)).
- Proyeksi tidak mengembalikan lat/lng, tetapi mengembalikan jarak, keterangan dan jam ([absensi.ts:95-111](../../../../src/server/actions/absensi.ts#L95)).

**Dampak bisnis.** Setiap pegawai dapat melihat jam masuk/pulang, catatan dan jarak dari kantor seluruh rekan kerja. Bertentangan dengan PO-08 (akses metadata lokasi dibatasi kewenangan).

**Dampak teknis.** Jalur rekap efektif yang baru sudah memakai scope `mine`/`all` (D-05), tetapi API raw lama tetap terbuka.

**Resolusi.** Terapkan scope server yang sama dengan rekap efektif: tanpa `absensi:report_all`, paksa `userId = session.user.id` dan abaikan parameter. Sembunyikan kolom jarak dan keterangan untuk scope `all` kecuali pemegang `absensi:manage`.

**Trade-off.** Pengguna yang selama ini memakai daftar raw untuk melihat rekan kerja kehilangan akses. Itu perilaku yang diinginkan PO-08.

**Acceptance criteria.**
- Akun staff memanggil `/api/absensi?userId=<lain>` → hanya data miliknya.
- Pemegang `absensi:report_all` melihat semua.
- Test RBAC nyata tanpa bypass role `admin`.

---

<a id="af-07"></a>
## AF-07 — Role staff default dapat mengubah geofence legacy

**Severity:** High · **[pre-existing]**, `absensi:sync` juga ada di role staff `origin/main`.

**Bukti.**
- Role staff memegang `absensi:sync`: [capabilities.ts:507](../../../../src/lib/rbac/capabilities.ts#L507).
- `addAbsensiLocation`, `deleteAbsensiLocation` dan `updateAbsensiConfig` menerima `absensi:sync`: [absensi-clock.ts:156-159](../../../../src/server/actions/absensi-clock.ts#L156), [:209-212](../../../../src/server/actions/absensi-clock.ts#L209), [:282-285](../../../../src/server/actions/absensi-clock.ts#L282).
- Label capability sendiri menyebut "izin lama" ([capabilities.ts:409](../../../../src/lib/rbac/capabilities.ts#L409)).

**Dampak bisnis.** Pegawai dapat menambah lokasi kantor di rumahnya atau memperbesar radius, lalu clock-in WFO dari mana saja. Integritas absensi WFO hilang.

**Dampak teknis.** Ketergantungan pada isi tabel role live. Jika role di DB sudah dikustomisasi, dampak bisa berbeda. Perlu inventaris.

**Resolusi.**
1. Inventaris pemegang `absensi:sync` di production (read-only).
2. Aksi lokasi/config legacy hanya menerima `absensi:manage` eksplisit, sama dengan aksi baru.
3. Cabut `absensi:sync` dari default role staff melalui migrasi data yang disetujui pemilik.
4. Jangka menengah: hapus aksi legacy setelah Location Pool baru aktif (AF-11).

**Trade-off.** Admin yang hanya punya `absensi:sync` kehilangan akses. Mereka perlu diberi `absensi:manage`.

**Acceptance criteria.** Akun staff default gagal menambah, menghapus lokasi dan mengubah config. Audit log mencatat percobaan ditolak.

---

<a id="af-08"></a>
## AF-08 — Projection reminder: bug reaktivasi dan biaya invalidasi

**Severity:** Medium

**Bukti.**
- Reaktivasi job suppressed membandingkan `now` dengan `expiresAt` lama, bukan baru: [attendance-reminder-plan.ts:195-201](../../../../src/server/lib/attendance-reminder-plan.ts#L195). Jika shift dimundurkan setelah expiry lama lewat, reminder hilang.
- Suppress oleh evaluator (mis. roster belum terbit) bersifat terminal dan tidak dapat direaktivasi: [attendance-reminders.ts:653-661](../../../../src/server/lib/attendance-reminders.ts#L653).
- 13 call site penanda dirty di 6 file, termasuk `roster_draft_saved` yang tidak memengaruhi jadwal ([attendance-management.ts:1747](../../../../src/server/actions/attendance-management.ts#L1747), resolver hanya membaca published, [attendance-schedule.ts:603](../../../../src/server/lib/attendance-schedule.ts#L603)).
- Metrik `projected` menghitung rencana, bukan baris tersisip ([attendance-reminders.ts:159](../../../../src/server/lib/attendance-reminders.ts#L159)). Lookup guard push via `event_id` tanpa index ([attendance-reminders.ts:1354](../../../../src/server/lib/attendance-reminders.ts#L1354), 0088).
- Evaluator sudah menghitung ulang due/expiry dari jadwal live saat eksekusi ([attendance-reminders.ts:637-684](../../../../src/server/lib/attendance-reminders.ts#L637)). Projection praktis hanya daftar kandidat plus ledger state.

**Dampak bisnis.** Reminder dapat hilang diam-diam setelah perubahan jadwal, justru skenario yang PO-03 jadikan normal.

**Dampak teknis.** Setiap mutasi baru yang memengaruhi jadwal wajib ingat menandai dirty. Ini rawan regresi.

**Resolusi.** Ganti dengan evaluator on-demand ([SIMPLIFICATION_RECOMMENDATIONS §4](SIMPLIFICATION_RECOMMENDATIONS.md#4-reminder-evaluator-on-demand)). Unique `(user_id, event_key)` pada `notification_events` menjadi satu-satunya state dedup. Jangan perbaiki bug projection kecuali cutover tertunda lebih dari satu siklus rilis.

**Trade-off.** Kehilangan visibilitas "antrean reminder masa depan" dan alasan suppress per job. Diganti log terstruktur tanpa PII dan, bila diperlukan, endpoint dry-run yang menghitung rencana hari ini secara on-demand.

**Acceptance criteria.** Shadow parity (G-06). Ubah jam masuk dari 09.00 ke 10.00 pukul 08.50: tidak ada reminder 08.45 susulan, reminder 09.45 terkirim.

---

<a id="af-09"></a>
## AF-09 — Approver tidak dapat menolak koreksi yang basisnya berubah

**Severity:** Medium

**Bukti.** Pemeriksaan `STALE_BASE` dijalankan sebelum percabangan approve/reject: [attendance-correction.ts:630-649](../../../../src/server/actions/attendance-correction.ts#L630).

**Dampak bisnis.** Skenario: pegawai mengajukan koreksi jam pulang hari ini, lalu benar-benar clock-out. Approver tidak bisa menyetujui maupun menolak. Hanya pemohon yang bisa membatalkan. Pengajuan menggantung di inbox approver.

**Resolusi.** Jalankan pemeriksaan basis hanya pada `decision === "approve"`. Reject selalu diizinkan untuk pengajuan pending.

**Trade-off.** Tidak ada.

**Acceptance criteria.** Pengajuan dengan basis berubah dapat ditolak dengan alasan, dan approve tetap menghasilkan `STALE_BASE`.

---

<a id="af-10"></a>
## AF-10 — Celah alur approver koreksi

**Severity:** Medium

**Bukti.**
- Approver grup yang mengajukan koreksi untuk dirinya gagal dengan `SELF_APPROVER_CONFIG` tanpa fallback: [attendance-correction.ts:118-123](../../../../src/server/actions/attendance-correction.ts#L118).
- Approver dinonaktifkan setelah penugasan: FK `ON DELETE SET NULL` (0086:43), pengajuan menggantung, tidak ada notifikasi.
- `reassignAttendanceCorrection` mencegah approver = pemohon, tetapi tidak mencegah **pelaku** reassign = pemohon: [attendance-correction.ts:883-915](../../../../src/server/actions/attendance-correction.ts#L883). Pengelola dapat memilih approver untuk pengajuannya sendiri.
- Approver lama tidak diberi notifikasi saat reassign.

**Dampak bisnis.** Approver grup tidak pernah bisa mengoreksi absensinya sendiri. Pengajuan dapat terjebak tanpa pemberitahuan.

**Resolusi.**
1. OD-03: buat pengajuan dengan `assigned_approver_id = NULL` dan tampilkan di daftar "Perlu penetapan approver" untuk pengelola.
2. Tolak reassign bila `session.user.id === request.userId`.
3. Notifikasi approver lama saat reassign.
4. Panel pengelola menampilkan pengajuan pending yang approvernya nonaktif atau null.

**Trade-off.** Satu state visual baru (tanpa enum baru, cukup `assigned_approver_id IS NULL`).

**Acceptance criteria.** Approver grup dapat mengajukan koreksi dan pengelola lain menetapkan approver. Pengelola yang juga pemohon gagal reassign pengajuannya sendiri.

---

<a id="af-11"></a>
## AF-11 — Dua permukaan admin lokasi, hard delete gagal FK

**Severity:** Medium

**Bukti.**
- Dua set aksi menulis `absensi_locations` dengan aturan akses berbeda: legacy [absensi-clock.ts:151-331](../../../../src/server/actions/absensi-clock.ts#L151) dan baru [attendance-management.ts:393-559](../../../../src/server/actions/attendance-management.ts#L393).
- `deleteAbsensiLocation` hard delete ([absensi-clock.ts:221](../../../../src/server/actions/absensi-clock.ts#L221)), sedangkan `attendance_group_locations` mereferensikan pool dengan `RESTRICT` (0085:104). Hapus lokasi yang dipakai grup → error tak tertangani.
- Lokasi disalin ke versi grup saat draft disimpan ([attendance-management.ts:944-955](../../../../src/server/actions/attendance-management.ts#L944)). Resolver tidak menyaring lokasi yang diarsipkan ([attendance-schedule.ts:552-556](../../../../src/server/lib/attendance-schedule.ts#L552)).
- UI: dialog lama punya pencarian Nominatim, dialog Kelola baru tidak punya pencarian maupun "gunakan lokasi saya" ([AttendanceManagement.tsx:1852-1903](../../../../src/components/absensi/AttendanceManagement.tsx#L1852)).

**Dampak bisnis.** Admin bingung dengan dua editor. Mengarsipkan lokasi tidak berdampak sampai versi grup baru diterbitkan.

**Resolusi.** Satu Location Pool di Kelola Absensi. Soft archive (`archived_at`). Resolver menyaring lokasi yang diarsipkan saat clock. Perubahan koordinat/radius lokasi mencatat audit dan berlaku segera (lokasi bukan bagian jadwal). Pensiunkan `AbsensiConfigDialog` dan aksi legacy.

**Trade-off.** Perubahan radius berlaku segera untuk semua grup. Sesuai harapan admin, dan histori tersimpan di `attendance_clock_sides.radius_m` per clock.

**Acceptance criteria.** Arsip lokasi yang dipakai grup berhasil dan clock WFO berikutnya tidak lagi mencocokkannya. Tidak ada error FK. Hanya satu entry point admin lokasi.

---

<a id="af-12"></a>
## AF-12 — Scheduler belum ada, penghematan CU bergantung cadence

**Severity:** Medium

**Bukti.**
- Tidak ada cron di [vercel.json](../../../../vercel.json) dan tidak ada `.github/workflows`. Route bearer-protected: [attendance-reminders/route.ts](../../../../src/app/api/cron/attendance-reminders/route.ts), [push-deliveries/route.ts](../../../../src/app/api/cron/push-deliveries/route.ts), [cron/route.ts](../../../../src/app/api/cron/route.ts).
- Tick idle reminder saat ini ≈5 statement. Evaluator on-demand diperkirakan ≈15–18 statement per tick idle (estimasi dari batch resolver [attendance-effective.ts:494-517](../../../../src/server/lib/attendance-effective.ts#L494)).
- Worker push idle ≈5 statement termasuk `count(*)` tanpa syarat ([push-delivery.ts:688-691](../../../../src/server/lib/push-delivery.ts#L688)). D-03 mengusulkan per menit.
- Fakta platform (dokumen publik, Desember 2026):
  - Vercel Hobby: cron minimum sekali per hari, presisi ±59 menit. Hobby untuk penggunaan pribadi non-komersial.
  - Neon Free: 100 CU-jam per proyek per bulan, scale-to-zero 5 menit (tidak dapat dimatikan di Free). Melewati kuota menangguhkan compute sampai bulan berikutnya.
  - Hostinger: cron tersedia di hPanel. Single hosting maksimal 2 cron job, Premium ke atas tidak terbatas. **Interval minimum tidak terdokumentasi**, wajib diuji.
  - GitHub Actions schedule: minimum 5 menit, best-effort, keterlambatan 15+ menit dilaporkan. Tidak cocok untuk jendela 10 menit.
  - Cloudflare Workers Free: 5 cron trigger per akun, 10 ms CPU. Cukup untuk `fetch` sederhana, perlu uji.

**Dampak bisnis.** Tanpa scheduler, reminder tidak berjalan sama sekali. Scheduler per menit 24/7 dapat menghabiskan ≈180 CU-jam/bulan (estimasi Codex) dan menangguhkan database seluruh ARKA.

**Dampak teknis.** Biaya Neon ditentukan jumlah wake-up dan durasi aktif, bukan jumlah query. Tick di jam kerja sebagian besar menumpang pada compute yang sudah aktif karena trafik pegawai. Biaya marginal terbesar ada pada tick di luar jam kerja dan akhir pekan.

**Resolusi.** Lihat [SIMPLIFICATION_RECOMMENDATIONS §5](SIMPLIFICATION_RECOMMENDATIONS.md#5-scheduler-dan-infrastruktur):
1. Satu route "attendance tick" yang menjalankan evaluator lalu memproses push delivery inline untuk event yang baru dibuat.
2. Scheduler eksternal hanya di dalam jendela operasional (diturunkan dari Shift Pool), cadence ≤5 menit.
3. Producer modul lain mencoba kirim push setelah commit (best effort), dengan worker sapuan berinterval jarang (mis. 15 menit di jam kerja).
4. Route menolak tanpa bearer sebelum akses DB (sudah ada) dan menolak tick di luar jendela tanpa query DB.

**Trade-off.** Shift di luar jendela tidak mendapat reminder kecuali jendela diperluas. UI Shift Pool harus memperingatkan hal ini. Push modul lain bisa terlambat hingga satu interval sapuan bila kirim inline gagal.

**Acceptance criteria.** Spike scheduler 3 hari kerja: ≥99% tick terjadi ≤60 detik dari jadwal. Pengukuran pilot: CU-jam bulanan, due→send p95 ≤ 5 menit, nol duplikat, missed reminder tercatat.

---

<a id="af-13"></a>
## AF-13 — Integrasi main: konflik `cuti.ts`, 0083, 0086 tidak re-runnable

**Severity:** Medium

**Bukti.**
- `git merge-tree --write-tree origin/main HEAD`: satu konflik di `src/server/actions/cuti.ts` (notifikasi tahap 1 saat submit). Main memakai `sendCutiInAppNotification(...)` setelah transaksi dengan `rule.effectiveLabelTahap1`. HEAD memakai `emitCutiNotificationInTx(..., tx)` dengan `config.labelTahap1` ([cuti.ts:705](../../../../src/server/actions/cuti.ts#L705)).
- Memilih sisi main tidak akan compile karena HEAD mengganti fungsi tersebut ([cuti.ts:161](../../../../src/server/actions/cuti.ts#L161)). Memilih sisi HEAD apa adanya salah label saat fallback self 1-step.
- HEAD tidak memiliki `0083_cuti_locked_step2_approver.sql`. Nomor 0084–0089 sengaja dipilih setelah 0083 (`0086` header). Journal Drizzle identik di kedua sisi (berakhir idx 59).
- 0086 memakai `CREATE TYPE` tanpa guard ([0086:19](../../../../drizzle/migrations/0086_attendance_correction.sql), :26, :34).

**Resolusi.** Ambil panggilan HEAD dan ganti label dengan `rule.effectiveLabelTahap1`. Tambah test: konfigurasi locked step-2 dengan fallback self 1-step menghasilkan label notifikasi yang benar. Untuk 0086, buat varian idempotent (`DO $$ ... EXCEPTION WHEN duplicate_object`) bila replay di lingkungan baru diperlukan, tanpa mengubah checksum file yang sudah tercatat di ledger Development. Mekanisme ini keputusan Codex.

**Acceptance criteria.** Branch kerja berisi semua commit origin/main. `cuti-approver-rule.test.ts` dan suite absensi lulus. Notifikasi tahap 1 menampilkan label efektif.

---

<a id="af-14"></a>
## AF-14 — Default jadwal BR-01 tidak ada di kode

**Severity:** Medium

**Bukti.** Default legacy weekday 09.00–18.00, weekend 09.00–17.00: [schema.ts:3155-3166](../../../../src/server/db/schema.ts#L3155), [absensi-clock.ts:74-77](../../../../src/server/actions/absensi-clock.ts#L74). Seed menyalin `absensi_config` live ([scripts/seed-attendance-management.ts:54-65](../../../../scripts/seed-attendance-management.ts#L54)).

**Dampak.** Grup default tidak sesuai BR-01 (Weekday 09.00–16.00, Weekend 08.00–17.00) kecuali `absensi_config` production sudah diubah.

**Resolusi.** Seed dua shift "Weekday" dan "Weekend" dengan nilai BR-01 dan dua grup default. Jangan ubah default kolom legacy. Baca `absensi_config` production (read-only) sebelum seed untuk konfirmasi.

**Acceptance criteria.** Setelah seed di staging: grup Weekday Sen–Jum 09.00–16.00, grup Weekend Sab–Min 08.00–17.00, keduanya dapat diubah.

---

<a id="af-15"></a>
## AF-15 — Resolver duplikat, roster per-grup, tanpa override individu

**Severity:** Medium

**Bukti.**
- Resolver tunggal [attendance-schedule.ts:464-721](../../../../src/server/lib/attendance-schedule.ts#L464) dan batch [:835-1177](../../../../src/server/lib/attendance-schedule.ts#L835) mengimplementasikan ulang logika yang sama hampir baris demi baris.
- Satu clock-in meresolusi jadwal ±5 kali (routing 3×, di bawah lock, di snapshot): [absensi-clock.ts:428-433](../../../../src/server/actions/absensi-clock.ts#L428), [:898](../../../../src/server/actions/absensi-clock.ts#L898), [:991-996](../../../../src/server/actions/absensi-clock.ts#L991).
- Override per pegawai/tanggal hanya ada di roster untuk grup bertipe roster. Libur grup berlaku untuk seluruh grup. Roster publish menghapus baris published lama, sehingga histori roster hanya ada di snapshot ([attendance-management.ts:2030-2051](../../../../src/server/actions/attendance-management.ts#L2030)).
- `attendance-management.ts` punya 22 aksi server (2.416 baris).

**Resolusi.** Satu fungsi resolver batch. Versi tunggal memanggil batch dengan satu pegawai. Urutan resolusi baru: membership → versi grup efektif → fixed weekday → libur bersama/nasional → libur grup → **Schedule Override individu** (menang atas semuanya). Tabel `attendance_schedule_overrides` unik per `(user_id, work_date)`. Roster existing dipetakan ke override.

**Trade-off.** Refactor resolver menyentuh jalur kritis. Mitigasi: golden test yang membandingkan output resolver lama dan baru untuk fixture yang sama sebelum resolver lama dihapus.

**Acceptance criteria.** Golden parity 100% pada fixture sintetis (≥13 pegawai × 60 hari termasuk libur, roster, overnight). Override work pada hari libur dan override off pada hari kerja berlaku.

---

<a id="af-16"></a>
## AF-16 — Invariant satu grup hanya di aplikasi

**Severity:** Low

**Bukti.** Hanya index biasa ([0085:96-100](../../../../drizzle/migrations/0085_attendance_management.sql)). Overlap dicegah lewat lock `users FOR UPDATE` + `findOverlappingMembership` ([attendance-management.ts:1253-1257](../../../../src/server/actions/attendance-management.ts#L1253), [:1350-1359](../../../../src/server/actions/attendance-management.ts#L1350)).

**Resolusi.** Tambah `EXCLUDE USING gist (user_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)` dengan `btree_gist` (didukung Neon). Validasi data Development bebas overlap terlebih dulu.

**Trade-off.** Ekstensi tambahan. Jika tidak disetujui, invariant aplikasi yang ada sudah memadai untuk 13 pegawai.

**Acceptance criteria.** Insert overlap langsung via SQL ditolak DB.

---

<a id="af-17"></a>
## AF-17 — Koordinat GPS basi dan sumber lokasi klien ≠ server

**Severity:** Low

**Bukti.** Koordinat dari "Cek GPS" sebelumnya dipakai ulang tanpa cek umur ([ClockInOutCard.tsx:262-265](../../../../src/components/absensi/ClockInOutCard.tsx#L262), [:302-305](../../../../src/components/absensi/ClockInOutCard.tsx#L302)). Untuk managed tanpa lokasi grup, klien memeriksa lokasi legacy sedangkan server memakai lokasi versi grup ([ClockInOutCard.tsx:181-197](../../../../src/components/absensi/ClockInOutCard.tsx#L181), [absensi-clock.ts:966-968](../../../../src/server/actions/absensi-clock.ts#L966)).

**Resolusi.** Kirim `timestamp` posisi. Server menolak posisi lebih tua dari 2 menit untuk WFO. Klien mendapat daftar lokasi dari status server yang sama dengan yang dipakai validasi.

**Acceptance criteria.** Clock WFO dengan posisi berumur 5 menit memaksa ambil ulang GPS.

---

<a id="af-18"></a>
## AF-18 — Geocoding legacy klien tanpa debounce, atribusi tile kurang

**Severity:** Low

**Bukti.** Nominatim dipanggil dari browser tanpa debounce/cache ([AbsensiConfigDialog.tsx:174-177](../../../../src/components/absensi/AbsensiConfigDialog.tsx#L174)). Tile `{s}.tile.openstreetmap.org` dengan atribusi "© OpenStreetMap" tanpa tautan dan kata "contributors" ([OfficeLocationMapPicker.tsx:61-64](../../../../src/components/absensi/OfficeLocationMapPicker.tsx#L61)). Tidak ada reverse geocoding di mana pun.

**Resolusi.** Pencarian lokasi admin melalui route server (`/api/geocode/search`, hanya `absensi:manage`) yang memanggil Geoapify Autocomplete dengan key di env server, debounce klien 400 ms, minimal 3 karakter, rate limit per user, timeout 3 detik, fallback input koordinat/URL Google Maps (parser sudah ada di dialog legacy) dan drag pin. Tile memakai `tile.openstreetmap.org` tanpa subdomain dengan atribusi lengkap. Reverse geocoding koordinat pegawai **tidak** diaktifkan sampai OD-05.

**Acceptance criteria.** Pencarian berjalan dengan key tidak terekspos di bundle klien. Provider timeout tidak memblokir simpan lokasi. Atribusi sesuai kebijakan tile.

---

<a id="af-19"></a>
## AF-19 — Inbox reminder basi, tanpa retensi event/delivery

**Severity:** Low

**Bukti.** Baris inbox "Clock-In Belum Tercatat" tetap ada setelah pegawai clock-in. Guard hanya menahan push ([notifications.ts:183-202](../../../../src/server/lib/notifications.ts#L183)). Tidak ada pruning untuk `notification_events`, `notification_push_deliveries` dan job reminder. Hanya inbox terbaca >90 hari yang dipangkas ([notifications.ts:653-666](../../../../src/server/lib/notifications.ts#L653)).

**Resolusi.** Saat clock sukses, tandai reminder hari itu sebagai terbaca (satu `UPDATE` di transaksi clock). Retensi delivery terminal 90 hari (usulan D-08 lama) di cron harian yang ada.

**Acceptance criteria.** Setelah clock-in, badge reminder hilang. Ukuran tabel delivery stabil setelah 90 hari.

---

<a id="af-20"></a>
## AF-20 — Flag rollout koreksi tidak dibaca, window tidak dicek saat keputusan

**Severity:** Low

**Bukti.** Flag `attendance_correction` di-seed (0084:153-159) tetapi tidak dibaca aksi koreksi. Window 30 hari hanya dicek saat submit ([attendance-correction.ts lib:11-24](../../../../src/server/lib/attendance-correction.ts#L11)).

**Resolusi.** Baca flag di submit. Window saat keputusan tidak perlu dicek ulang: PO-05 membatasi **pengajuan**. Dokumentasikan perilaku ini secara eksplisit.

**Acceptance criteria.** Flag `off` → submit ditolak dengan pesan jelas, pengajuan pending tetap dapat diputuskan.

---

<a id="af-21"></a>
## AF-21 — UI absensi: dark mode, error tampil sebagai kosong, Kelola monolitik

**Severity:** Medium

**Bukti (rinci di [UI_UX_SPECIFICATION §2](UI_UX_SPECIFICATION.md#2-temuan-ui-existing)).**
- Warna status hanya mode terang di kalender ([AbsensiCalendar.tsx:28-36](../../../../src/components/absensi/AbsensiCalendar.tsx#L28)). Seluruh modul hanya punya 2 pemakaian `dark:`.
- Error fetch tampil sebagai data kosong ([AbsensiCalendar.tsx:63-82](../../../../src/components/absensi/AbsensiCalendar.tsx#L63), [AbsensiStats.tsx:56](../../../../src/components/absensi/AbsensiStats.tsx#L56), [ClockInOutCard.tsx:114-116](../../../../src/components/absensi/ClockInOutCard.tsx#L114)).
- `AttendanceManagement.tsx` 2.019 baris, ±60 `useState`, satu `isPending` bersama ([:149-240](../../../../src/components/absensi/AttendanceManagement.tsx#L149)).
- Publish tanpa konfirmasi ([:1218-1230](../../../../src/components/absensi/AttendanceManagement.tsx#L1218), [:1446](../../../../src/components/absensi/AttendanceManagement.tsx#L1446)).
- "Hari ini" kalender memakai waktu perangkat, bukan WIB ([AbsensiCalendar.tsx:147](../../../../src/components/absensi/AbsensiCalendar.tsx#L147)).

**Resolusi.** Spesifikasi UI baru. Pecah Kelola menjadi sub-route per entitas. Gunakan `MobileStatusBadge`/Badge `success`/`warning`, `EmptyState`, state error dengan "Coba lagi".

**Acceptance criteria.** Checklist UI pada [UI_UX_SPECIFICATION §5](UI_UX_SPECIFICATION.md#5-checklist-penerimaan-ui).

---

<a id="af-22"></a>
## AF-22 — Drift dokumentasi Codex terhadap source dan PO

**Severity:** Low

**Bukti dan koreksi.**

| Dokumen | Pernyataan | Koreksi |
| --- | --- | --- |
| RESOURCE_OPTIMIZATION | Due default 08.45/07.45 | Kode −5 menit (AF-05). |
| CURRENT_STATE_AUDIT | "Guard edit menolak tanggal/window tertentu" | Aturan menyeluruh minimal besok + snapshot (AF-02). |
| CURRENT_STATE_AUDIT | "Freeze existing memengaruhi jadwal pulang" | Jam pulang dibekukan dan tidak dapat diedit sama sekali. |
| CURRENT_STATE_AUDIT | "lokasi grup" | Lokasi per **versi** grup, disalin dari pool (AF-11). |
| TECHNICAL_IMPACT / PROPOSED_ARCHITECTURE | Penugasan memakai "rentang" | Satu tanggal, jam teks `HH:mm`. |
| DECISION_LOG | SS-04, SS-05, SS-07 terbuka | Sebagian besar ditutup PO-01–PO-07. Sisa: OD-01–OD-10. |
| IMPLEMENTATION_PLAN | Gemini mengambil unit | Gemini tidak tersedia. |
| BUSINESS_REQUIREMENTS BR-01 | Default 09.00–16.00 | Kode/seed 09.00–18.00 (AF-14). |
| DATABASE_IMPACT | Tidak menyebut tabel sisi clock / pemisahan snapshot | Lihat rekomendasi. |

**Resolusi.** Codex memperbarui paket dokumen setelah menerima review ini. Untuk handoff implementasi, review ini menjadi rujukan atas pernyataan yang dikoreksi.
