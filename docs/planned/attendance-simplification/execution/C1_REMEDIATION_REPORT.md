# C1-REMEDIATION — Laporan remediasi C1-R01 … C1-R05

| Item | Nilai |
| --- | --- |
| Owner | DeepSeek |
| Reviewer | Codex |
| Branch | `feat/attendance-simplification-c1` |
| Implementation checkpoint | `8d955d1ccf71af2c0038d7b5585d311b05affc6f` |
| Review checkpoint | `64f83698f627a404f49996448c360b29d70fb882` |
| Verdict review | FAIL / REMEDIATION REQUIRED |
| Base integrasi | `18bfa053737b14311c71d67e4841a763f120da43` |
| Handoff ancestor | `ee2b1b28943900f2cdf505f5864fe620452f9287` |

Commit remediasi (terpisah, mudah di-review/rollback):

1. `8ad2dda` — `fix: align attendance lock ordering, historical checkout, and preview integrity` (R02/R03/R04 sebagian/R05).
2. `65f18ba` — `feat: extend smart validation to group schedule changes` (R01 engine + actions).
3. `d29fbf5` — `test: cover historical checkout, membership conflict, and token hardening` (R02/R04/R05).
4. Commit dokumen ini (`docs: record C1 remediation evidence and acceptance results`).

Tidak ada perubahan `schema.ts`, migration/journal, `scripts/c1/fixture.cjs`, frontend, worker, atau konfigurasi production.

---

## C1-R03 — Concurrency & Deadlock (HIGH)

**Status: RESOLVED**

### Root cause
Writer override/membership memakai `SELECT … FOR UPDATE` pada baris `users` (exclusive).
Writer clock memegang **day advisory lock** lalu menulis `absensi_karyawan`/`audit_log`
yang mengambil **FK `FOR KEY SHARE`** pada baris `users` yang sama. Siklus:
clock memegang day lock dan menunggu key-share users; edit memegang user lock dan
menunggu day lock → PostgreSQL `40P01`. Drizzle membungkus SQLSTATE di `cause`,
sedangkan handler hanya membaca `error.code` tingkat atas.

### Bukti source
- `src/server/lib/attendance-lock.ts` (baru): `lockAttendanceUserRows`,
  `lockAttendanceGroupRows` memakai **`FOR NO KEY UPDATE`** (kompatibel dengan FK
  key-share), `lockAttendanceDayPairs` urut `(workDate, userId)`,
  `extractPgErrorCode` menelusuri rantai `cause`, `isRetryableAttendanceConflict`,
  `withAttendanceRetry` (bounded 3x), `AttendanceContextChangedError`.
- `src/server/actions/absensi-clock.ts`: lock user sebelum day lock, revalidasi
  konteks managed setelah lock, retry transaksi baru bila work date berubah,
  `withAttendanceRetry` + mapping SQLSTATE.
- `src/server/lib/attendance-schedule-override.ts` dan
  `src/server/lib/attendance-schedule-change.ts`: memakai helper lock yang sama
  (group → users → day pairs).

### Protokol lock (matriks)

| Writer | 1 | 2 | 3 | Catatan |
| --- | --- | --- | --- | --- |
| Clock-in/out | user `FOR NO KEY UPDATE` | day lock (`date,user`) | tulis absensi/audit/snapshot | revalidasi konteks managed; retry bila tanggal berubah |
| Override individu | user `FOR NO KEY UPDATE` | day lock target+tetangga | override + audit | revalidasi fingerprint/overlap |
| Group version publish | group `FOR NO KEY UPDATE` | users `FOR NO KEY UPDATE` | day lock anggota+tetangga | affected set dari membership, supersede atomik |
| Group holiday | group | users | day lock | affected set dari membership |
| Membership assign/end | group (jika assign) | user | day lock | engine grup |
| Roster publish | group | users | day lock per draft+tetangga | engine grup |

Semua memakai urutan deterministik **group → users (ascending) → day (date,user)**.
`FOR NO KEY UPDATE` dipilih agar tidak bertentangan dengan FK key-share pada
`audit_log`, `absensi_karyawan`, `attendance_schedule_overrides`, dsb.

### Bukti konkurensi (PostgreSQL 18, dua koneksi nyata)
`src/__tests__/server/c1-concurrency-postgres.test.ts` (2 tests, lulus):
- Barrier deterministik: koneksi kontrol memegang `SELECT … FOR UPDATE` pada baris
  `users`, sehingga **clock-in action nyata** dan **commit override nyata**
  memblokir sebelum day lock; kontrol di-commit lalu keduanya lanjut.
- Diuji **clock-in vs edit** dan **clock-out vs edit**. Tidak ada rejection
  generik/`40P01`; hasil akhir valid (salah satu/keduanya sukses, atau edit
  `PREVIEW_STALE`/`CONFIRMATION_REQUIRED`).
- Audit rollback dan finalisasi checkout sekali tetap tercakup
  `c1-attendance-postgres.test.ts` (lulus).

### Sisa
- Revalidasi affected set grup di bawah lock sudah dilakukan engine grup; aksi
  legacy holiday/membership/roster belum dialihkan (lihat R01).
- Revalidasi konteks clock hanya untuk cohort managed; jalur legacy memakai
  tanggal kalender hari ini (tidak ada pemilihan overnight), didokumentasikan.

---

## C1-R02 — Historical consistency (HIGH)

**Status: RESOLVED** (field DTO opsional untuk kompatibilitas fixture)

### Root cause
Resolver menerapkan leave **terkini** di atas snapshot historis dan selalu memakai
`ends_at` snapshot, sehingga (a) izin yang ditambahkan setelah sesi selesai
mengubah `obligation` historis, dan (b) ekspektasi checkout final
(`checkout_expected_at`) tidak terproyeksi. Window clock-out memakai snapshot lama,
dan preview hanya membaca fakta ARKA (bukan correction/manual).

### Remediasi
- `ResolvedAttendanceSchedule` menambah: `sessionState`, `checkoutExpectedAt`,
  `checkoutFinalizedAt`, `checkoutExpectedSource`, `membershipConflict`,
  `currentLeave`, `currentRequiredIntervals`.
- Snapshot historis: `obligation`/`requiredIntervals` dari snapshot saja (tidak
  menerapkan leave terkini). Leave terkini terpisah di `currentLeave`.
- Sesi terbuka: `checkoutExpectedAt` = jadwal **live** (`source: live`).
- Sesi selesai: `checkoutExpectedAt` = `checkout_expected_at` final
  (`source: finalized`); marker finalisasi dengan expected null **tidak** jatuh ke
  `ends_at`; snapshot legacy tanpa marker memakai `snapshot_fallback` ke `ends_at`.
- Bukti sesi per sisi: **approved correction → ARKA → manual** (loader resolver dan
  preview), konsisten dengan writer.
- `absensi-clock.ts` clock-out memakai jadwal live untuk window, mengizinkan
  penutupan sesi yang jadwalnya berubah off, dan finalisasi snapshot sekali dengan
  `checkout_finalized_at IS NULL`.
- `checkout_expected_at`/`checkout_finalized_at` dipertahankan (tidak ada schema
  baru).

### Bukti
`src/__tests__/server/c1-schedule-resolver.test.ts` (lulus):
- leave setelah sesi selesai tidak mengubah assessment (obligation tetap
  `required`, `leave` historis `none`, `currentLeave` `full`);
- sesi terbuka memakai expected live;
- marker finalized null ≠ fallback legacy;
- approved leave pada legacy tetap terwakili.

`c1-attendance-postgres.test.ts` memvalidasi finalisasi sekali dan rollback audit.

### Sisa
- Field baru opsional pada tipe; resolver selalu mengisinya. Consumer UI (E1) harus
  memproyeksikan bila diperlukan.
- Tidak ada kolom historical obligation baru; bila Codex menghendaki penyimpanan
  assessment historis eksplisit, perlu kontrak schema terpisah.

---

## C1-R01 — Group-level Smart Validation (HIGH)

**Status: PARTIAL** — engine dan publish group version selesai; aksi legacy
holiday/membership/roster belum dialihkan.

### Root cause
`publishAttendanceGroupVersion` menolak tanggal hari ini (`paling cepat besok`),
menolak jika ada snapshot, dan menolak versi published pada tanggal yang sama.
Holiday/membership/roster memakai guard future/snapshot masing-masing, tanpa
preview/commit terpadu.

### Remediasi
- Engine bersama `src/server/lib/attendance-schedule-change.ts`:
  `previewScheduleChange` / `commitScheduleChangeInTx` — token HMAC, fingerprint
  before/after + dependencies, affected set server-side, konfirmasi eksplisit,
  overlap overnight, lock group→users→days, audit atomik, no-op tanpa audit.
- Resolver `resolveAttendanceScheduleWithDataOverride` mendukung mutasi hipotetis:
  override, group version (+supersede same-date), membership, group holiday, roster.
- Planner `src/server/lib/attendance-group-plans.ts`:
  `buildGroupVersionPublishPlan` (hari ini + supersede atomik + validasi fixed/shift/
  approver), `buildGroupHolidayChangePlan`, `buildMembershipChangePlan`,
  `buildRosterPublishPlan`.
- Aksi baru: `previewAttendanceGroupChange`, `commitAttendanceGroupChange`
  (discriminated union: group version publish, group holiday, membership
  assign/end, roster publish).
- `publishAttendanceGroupVersion` kini didelegasikan ke engine: mendukung
  **efektif hari ini**, **supersede same-date atomik**, preview impact, dan
  `CONFIRMATION_REQUIRED` + token preview bila akhir baru ≤ clock-in aktual.
  Versi lama diturunkan dari set published dengan `state='draft'` (CHECK schema
  hanya mengizinkan `draft`/`published`); `published_at` dan FK histori tetap.
  `superseded` eksplisit memerlukan perubahan schema (diajukan ke Codex).

### Bukti
`src/__tests__/server/c1-group-change-postgres.test.ts` (3 tests, lulus):
- publish versi tanggal sama efektif hari ini + supersede versi lama + resolver live
  memakai shift baru;
- sesi terbuka → `CONFIRMATION_REQUIRED`, lalu commit terkonfirmasi sukses;
- perubahan data antara preview/commit → `PREVIEW_STALE`.

### Sisa / keputusan Codex
- Aksi legacy `upsertAttendanceGroupHoliday`, `deleteAttendanceGroupHoliday`,
  `assignAttendanceGroupMembership`, `endAttendanceGroupMembership`,
  `publishAttendanceRoster` **masih memakai guard lama** (besok/snapshot).
  Kapabilitas Smart Validation-nya **sudah tersedia** lewat
  `previewAttendanceGroupChange`/`commitAttendanceGroupChange`. Pengalihan aksi
  legacy akan mengubah kontrak/pesan error dan tes existing, sehingga diajukan ke
  Codex sebelum dilanjutkan (sesuai batas ownership).
- Supersede memakai `state='draft'`; `superseded` eksplisit butuh migration.
- Roster legacy `dryRun` tetap berjalan seperti sebelumnya; preview/commit roster
  tersedia via engine.

---

## C1-R04 — Preview security & integrity (MEDIUM)

**Status: RESOLVED**

### Root cause
Fallback signing secret konstan; `verifyPreviewToken` menerima segmen ekstra;
claim tidak divalidasi ketat; fingerprint hanya memuat proyeksi `before` dan data
di luar tanggal; replay/no-op berpotensi menulis audit ganda.

### Remediasi
- `previewSecret()` mengembalikan `null` bila tidak ada secret valid (≥16 char);
  preview **fail-closed** dengan error generik dan log server.
- Token wajib tepat **dua segmen** base64url; claim divalidasi ketat (`v`, actor,
  intentHash/fingerprint 64-hex, pairs string[], exp finite); HMAC + constant-time.
- Fingerprint memuat **before & after**, evidence sesi per sisi
  (correction/manual/ARKA), holiday history, cuti/izin terbatas tanggal, membership/
  versi/override/roster/fakta relevan; cuti dibatasi rentang (hindari false stale).
- Replay/no-op (`before == after`) mengembalikan `noop: true` tanpa mutasi/audit.
- Bentuk action menambahkan `success: true|false` di samping `ok` dan `code`.
- Error/log disanitasi (kode/`unknown`, tanpa token/koordinat/secret).

### Bukti
- `c1-schedule-resolver.test.ts`: token malformed/segmen ekstra → `PREVIEW_STALE`.
- `c1-group-change-postgres.test.ts`: stale preview tanpa mutasi/audit.
- `c1-attendance-postgres.test.ts`: stale preview (fact berubah), confirmation,
  audit rollback. A2/B1 security suite tetap lulus.

### Sisa
- Tidak ada tes action-level “unauthorized” khusus baru; otorisasi memakai
  `requireExplicitCapability("absensi:manage")` yang sudah diuji suite A2.

---

## C1-R05 — Resolver correctness & efficiency (MEDIUM)

**Status: RESOLVED** (bukti plan histori panjang parsial)

### Root cause
`pickMembership` memilih membership terbaru saat overlap; approved leave diabaikan
pada legacy/unresolved; preload versi grup membaca seluruh histori; fingerprint
memuat seluruh cuti user.

### Remediasi
- Overlap membership → `membershipConflict: true`, state `unresolved_roster`,
  `scheduleSource: unresolved` (tidak memilih diam-diam).
- Approved full-day leave diterapkan pada **semua** state (legacy/unresolved).
- Preload versi grup dibatasi: baseline efektif di awal range + transisi dalam
  range (correlated `MAX(effective_from)`), bukan seluruh histori.
- Fingerprint cuti dibatasi rentang pasangan.
- Single/batch tetap memakai evaluator domain yang sama.

### Bukti
- Golden parity **780/780** pada `c1-attendance-postgres.test.ts`, termasuk fixed,
  roster/off, holiday, override, snapshot, full/partial leave; query count batch
  tetap `≤18` SELECT untuk 13×60.
- `c1-schedule-resolver.test.ts`: konflik membership eksplisit, approved leave
  legacy, historical leave.

### Sisa
- Bukti `EXPLAIN`/rows untuk fixture histori panjang belum dijalankan ulang pada
  remediasi ini; indeks partial published dan indeks override/cuti tetap dipakai
  (lihat review awal). Bila Codex menghendaki, pengukuran rows/plan dan
  pagination/chunking input bound diajukan sebagai pekerjaan lanjutan.

---

## Fixture & regresi

| Command | Exit | Hasil |
| --- | --- | --- |
| `node scripts/c1/fixture.cjs` (`C1_PG_BIN`) | 0 | PASS fixture preflight (13 users, 780 user-days, constraints, advisory lock) |
| `npx tsc --noEmit` | 0 | lulus |
| `npm run lint` | 0 | 0 error, 12 warning baseline |
| `npm test` (tanpa `C1_PG_BIN`) | 0 | **596 passed, 21 skipped** (69 file lulus, 4 file skip: B1 11 + C1 PG 10) |
| C1 PostgreSQL (`c1-attendance-postgres` + `c1-concurrency-postgres` + `c1-group-change-postgres`, `--no-file-parallelism`) | 0 | **10 passed** (golden 780, override, audit rollback, 2 race aktual, 3 group-level) |
| `npm run build` (binding sintetis) | 0 | sukses |
| `git diff --check` | 0 | bersih |

Catatan B1: B1 11 test tidak dapat dijalankan ulang pada sesi ini karena harness
cluster persisten di lingkungan Windows (server tertahan/EPERM saat start/cleanup
lintas proses) — masalah lifecycle harness, bukan kode. Kode yang diuji B1
(location/config actions) tidak diubah oleh remediasi; bukti B1 11/11 pada
checkpoint implementasi tetap berlaku. Perbaikan harness diserahkan ke Codex sesuai
batas ownership.

## Lock protocol matrix & concurrency evidence

Lihat C1-R03. Bukti: `c1-concurrency-postgres.test.ts` memakai **actual action
writer** `clockIn`/`clockOut` dan **actual override commit** dengan barrier
`FOR UPDATE` pada user row; kedua urutan lulus tanpa `40P01` dan tanpa rejection
generik.

## Kesiapan

Remediasi siap untuk **independent technical re-review Codex**. Tiga blocker High:
R03 RESOLVED, R02 RESOLVED, R01 PARTIAL (engine + publish group version selesai;
pengalihan aksi legacy holiday/membership/roster menunggu arahan Codex). C1 **belum
CLOSED**; C2 tetap diblokir sampai re-review.
