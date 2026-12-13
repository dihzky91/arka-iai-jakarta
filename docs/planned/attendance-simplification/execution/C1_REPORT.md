# C1 — Unified Schedule Resolver & Smart Validation Report

| Item | Nilai |
| --- | --- |
| Owner | DeepSeek (Backend Engineer) |
| Reviewer | Codex |
| Branch | `feat/attendance-simplification-c1` |
| Base / integration HEAD | `18bfa053737b14311c71d67e4841a763f120da43` |
| Handoff contract | `ee2b1b28943900f2cdf505f5864fe620452f9287` (ancestor terverifikasi) |
| Baseline schema/migration | Tanpa perubahan (0083–0090 milik Codex) |

## 1. Ringkasan

C1 mengimplementasikan satu domain evaluator jadwal yang dipakai bersama oleh
`resolveAttendanceSchedule`, `resolveAttendanceScheduleBatch`, preview Smart
Validation, serta jalur clock yang ada. Semua mutasi jadwal baru bersifat read-only
saat preview dan atomik saat commit, memakai `acquireAttendanceDayLock` existing,
dan menulis satu audit per mutasi dengan rollback penuh bila audit gagal.

## 2. Business rules implemented

- Precedence tunggal: snapshot (purpose `attendance`) → cohort/legacy → membership
  efektif → versi grup published → fixed/roster → libur nasional/cuti bersama →
  aturan grup (`off` / `working_override`) → override individu → cuti/izin.
- `scheduleSource` (`snapshot|override|fixed|roster|group_holiday|shared_holiday|legacy|unresolved`),
  `obligation` (`required|none|unknown`), `leave` (`none|full|partial`), dan
  `requiredIntervals` ditambahkan ke DTO.
- Effective-dated membership, published group version, immutable shift version,
  fixed weekly, legacy roster compatibility, group holiday override, individual
  work/off override, overnight, historical snapshot, legacy dan unresolved.
- Cuti approved penuh dan izin/sakit/cuti lokal sehari penuh menutup kewajiban;
  izin parsial mengurangi `requiredIntervals` (mendukung >1 interval).
- `purpose: "live"` melewati snapshot untuk scheduling/preview/pulang sesi terbuka;
  default `attendance` mempertahankan prioritas snapshot.
- Template default BR-01 terpisah: Weekday Senin–Jumat 09.00–16.00, Weekend
  Sabtu–Minggu 08.00–17.00 WIB; configurable, idempotent, tanpa auto-enroll, dan
  tanpa mengubah jadwal legacy.
- Override work/off/revert, paired replacement day (off + work dalam satu
  transaksi), effective date WIB, audit before/after, serta validasi membership,
  grup published, versi shift, dan overlap overnight/tetangga.
- Smart Validation preview read-only dengan token server terikat actor, intent
  kanonik, affected set, dan fingerprint basis baca. Commit reauthorize, lock
  user row ascending lalu day lock, re-read, recompute fingerprint/impact,
  menolak preview stale, dan meminta konfirmasi eksplisit + alasan bila jam
  pulang baru ≤ clock-in aktual atau hari berubah off.
- Clock-out managed memfinalisasi `checkout_expected_at`/`checkout_finalized_at`
  sekali secara atomik dari jadwal `live`; perubahan jadwal berikutnya tidak
  menulis snapshot.

## 3. Changed files

Resolver & domain:

- `src/server/lib/attendance-schedule.ts` — evaluator tunggal + preload set-based,
  `purpose`, `scheduleSource`, `obligation`, `leave`, `requiredIntervals`,
  override precedence, preview resolver.
- `src/server/lib/attendance-schedule-override.ts` (baru) — intent kanonik,
  preview token/HMAC, fingerprint basis baca, commit atomik, audit, lock order.

Server actions & validator:

- `src/server/actions/attendance-management.ts` — `previewAttendanceScheduleOverride`,
  `commitAttendanceScheduleOverride`.
- `src/lib/validators/attendance-management.schema.ts` — intent + preview/commit.
- `src/server/actions/absensi-clock.ts` — **hanya** finalisasi snapshot clock-out
  (lock/snapshot integration; menunggu review Codex).
- `scripts/seed-attendance-management.ts` — `seedDefaultAttendanceTemplate`
  deterministic terpisah (tidak mengubah `seedAttendanceManagement`).

Tes:

- `src/__tests__/server/c1-schedule-resolver.test.ts` (baru, unit).
- `src/__tests__/server/c1-attendance-postgres.test.ts` (baru, PostgreSQL 18 fixture).
- Penyesuaian fixture DTO/ mock lama agar mencerminkan kolom DB nyata
  (`attendance-phase4.fixtures.ts`, `phase2-*`, `phase3-*`).

Tidak ada perubahan pada `src/server/db/schema.ts`, migration/journal,
`scripts/c1/fixture.cjs`, frontend, RBAC, cron/push, atau konfigurasi production.

## 4. Resolver contract

```ts
resolveAttendanceSchedule(userId, workDate, { now?, executor?, purpose? })
resolveAttendanceScheduleBatch({ userIds, dates, now?, executor?, purpose? })
// purpose: "attendance" (default) | "live"
```

DTO dasar dipertahankan; tambahan:

```ts
scheduleSource: "snapshot"|"override"|"fixed"|"roster"|"group_holiday"|"shared_holiday"|"legacy"|"unresolved";
obligation: "required"|"none"|"unknown";
leave: "none"|"full"|"partial";
requiredIntervals: readonly { start: Date; end: Date }[];
```

Batch memakai preload set-based: snapshot, rollout, membership, versi grup, fixed,
roster, libur grup/shared, override, cuti approved, dan izin lokal dimuat dalam
jumlah query konstan (≤18 SELECT untuk 13×60), tanpa N+1. Single memakai pipeline
evaluator yang sama.

## 5. Golden parity

- 13 pegawai sintetis × 60 tanggal sejak `2030-01-01` = **780 pasangan**.
- Ekspektasi independen: weekday 09.00–16.00, weekend 08.00–17.00, plus override
  off `2030-01-04` dan overnight 22.00–06.00 `2030-01-05` untuk `c1-user-1`.
- Hasil: **780/780 cocok** untuk independent expectation, single resolver, dan
  batch resolver (`state`, `scheduleSource`, start/end, offset, instan).
- Query count batch konstan `≤18` untuk 780 pasangan (bukti anti N+1).

## 6. Performance & query evidence

- `loadResolverData` melakukan preload set-based (2–4 gelombang query), lalu
  evaluasi murni di memori untuk seluruh pasangan.
- Tes menghitung pemanggilan `select` via executor terbungkus: `selectCount ≤ 18`
  untuk 13 pegawai × 60 tanggal (tidak tumbuh terhadap jumlah pasangan).

## 7. Concurrency evidence (PostgreSQL 18 nyata)

- Dua urutan clock/edit diuji:
  - clock fact → edit: preview mendeteksi `checkInAt`, `requiresConfirmation=true`,
    commit dengan konfirmasi berhasil.
  - edit → clock: override berlaku, fact clock tetap tersimpan dan resolver `live`
    membaca override.
- **Day-lock serialization**: transaksi pemegang `acquireAttendanceDayLock` menahan
  writer kedua (belum selesai >300 ms); setelah lock dilepas, commit selesai dan
  sukses tanpa deadlock.
- Commit mengunci user row ascending lalu day lock terurut tanggal→userId; re-read
  dan recompute fingerprint di bawah lock.

## 8. Security regression

- Preview/commit memerlukan `requireExplicitCapability("absensi:manage")`.
- Token terikat actor; token/intent/affected set/fingerprint diverifikasi ulang.
- Audit tidak menyimpan token preview mentah maupun koordinat.
- Audit failure menggagalkan mutasi (diuji via constraint `audit_log`).
- Suite A2 security existing tetap lulus (590 tes tanpa fixture).

## 9. Test commands & results

| Command | Hasil |
| --- | --- |
| `node scripts/c1/fixture.cjs` (`C1_PG_BIN` PostgreSQL 18) | PASS — 13 users, 780 user-days, constraints, two-session advisory lock |
| `npx tsc --noEmit` | exit 0 |
| `npm run lint` | 0 errors, 12 warnings baseline |
| `npm test` (tanpa `C1_PG_BIN`) | 590 passed, 16 skipped (69 file lulus, 2 file skip: B1 11 + C1 5) |
| `npx vitest run src/__tests__/server/c1-attendance-postgres.test.ts` (`C1_PG_BIN`) | **5 passed** (golden parity, override/Smart Validation, audit rollback, concurrency, default seed) |
| `npm run build` | sukses (binding aman, env sintetis) |
| `git diff --check` | exit 0 |

## 10. Known limitations

- **Interpretasi scope Smart Validation**: C1 menerapkan preview/commit untuk
  **schedule override individu** (work/off/revert/replacement). Perubahan jadwal
  grup/shift existing (`publishAttendanceGroupVersion`, holiday) masih memakai
  guard AF-02 lama (menolak efektif hari ini / snapshot) dan belum diubah; hal ini
  dicatat untuk keputusan Codex apakah immediate group-version change masuk C1
  atau unit terpisah.
- `obligation`/`leave` untuk snapshot historis dihitung dari state snapshot + data
  cuti/izin saat pembacaan; fakta jadwal snapshot tetap immutable.
- Token preview memakai `ATTENDANCE_PREVIEW_SECRET`/`BETTER_AUTH_SECRET`; produksi
  wajib sudah menyetel `BETTER_AUTH_SECRET` (sudah required env).
- `absensi-clock.ts` hanya diubah untuk finalisasi snapshot; perilaku clock off-day,
  GPS, dan Penugasan tetap di luar C1.
- Belum ada aksi daftar override khusus UI (dibutuhkan E1); tabel dan DTO sudah
  siap.

## 11. Remaining dependencies

- Review Codex atas: (a) perubahan `absensi-clock.ts` (finalisasi snapshot),
  (b) interpretasi scope Smart Validation, (c) kewajaran fingerprint basis baca.
- D2 (reminder) dapat mulai memakai `purpose: "live"`/DTO baru setelah C1 direview.
- E1 (frontend) memakai aksi preview/commit yang tersedia.
- B1-D2 tetap prasyarat merge/deployment terpisah; tidak ada DDL baru di C1.

## 12. Acceptance criteria mapping

| AC | Bukti |
| --- | --- |
| AC-01 | Default BR-01 seed idempotent (PG test), shift custom/weekday-weekend, override work/off, hari pengganti atomik, overnight, boundary membership/versi |
| AC-02 | Preview/commit Smart Validation, konfirmasi + alasan untuk akhir ≤ clock-in, preview stale, audit rollback, race clock/edit dengan lock, sesi selesai tetap histori |
| AC-07 (resolver/partial leave) | `leave`/`obligation`/`requiredIntervals` penuh dan parsial multi-interval; snapshot read-only |
| AC-09 (parity/scope) | Golden parity 780/780; guard `absensi:manage`; suite A2 existing lulus |
| Fixture preflight | `node scripts/c1/fixture.cjs` PASS pada cluster loopback disposable |

## 13. Handoff kepada Codex

- Base branch `feat/attendance-simplification-c1` dari `18bfa05`; handoff `ee2b1b2`
  terverifikasi ancestor.
- Tidak ada perubahan schema/migration/fixture lifecycle; tidak ada akses Neon,
  cron/email/push, merge, deployment, atau penutupan B1.
- Mohon tinjau khusus diff `src/server/actions/absensi-clock.ts` (satu blok
  finalisasi snapshot) sebelum transisi status C1.
- Keputusan terbuka: apakah immediate group-version change (AF-02 relaxation) perlu
  dimasukkan ke C1 atau unit lanjutan.
