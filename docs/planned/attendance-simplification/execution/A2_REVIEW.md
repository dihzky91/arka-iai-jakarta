# A2-REVIEW — Review keamanan independen AF-06 dan AF-07

- Tanggal 11 Desember 2026. Reviewer Claude, implementation owner Codex.
- Commit yang direview: `23d4d37e4a59ccbc08d66aebf0539b33a788a52c` (`fix: harden attendance data access and geofence authorization A2`).
- Base: `b418296cf89df4f14967dd884d69108232d4a576`. Satu commit, 32 file.

## Kesimpulan

1. **Implementation verdict: PASS WITH NOTES.** Tidak ada temuan Critical, High atau Medium pada kode A2, dan tidak ditemukan jalur akses lintas pegawai lewat manipulasi parameter client. **Tidak ada security blocker, A2 dapat ditutup.**
2. **Production rollout readiness: NOT READY.** Kodenya layak, tetapi prasyarat rilis (inventory grant, gate schema AF-01, verifikasi staging) belum dikerjakan.

Perhatian untuk Product Owner: `origin/main` (`91ab621`) **masih memuat kedua celah**. Lihat [Blocker rollout](#blocker-rollout-production).

## Scope dan metode

Diff penuh terhadap base, inventaris seluruh pembaca dan penulis `absensi_karyawan`, `absensi_locations`, `absensi_config` di `src`, guard seluruh server action pengelolaan absensi, DTO koreksi, pembaca `audit_log`, cache dashboard, route API, komponen UI, dan 29 tes baru. Application code, role, grant dan schema tidak diubah. Tidak ada akses database nyata, migration, pengiriman notifikasi atau deployment.

## Bukti source

### AF-06

| Fokus | Hasil | Lokasi |
| --- | --- | --- |
| Identitas dan owner query | ID owner berasal dari sesi. Filter ID asing atau bertipe bukan string ditolak sebelum query. `""` dan `null` jatuh ke ID sendiri pada scope self. | `absensi.ts` `resolveReportUserId` (baris 57) |
| Raw list dan stats | Scope `all` hanya dengan `report_all`. Proyeksi SQL tidak memilih koordinat, jarak, catatan atau ID DingTalk. | `absensi.ts` baris 79, 157 |
| Effective list dan stats | Guard yang sama. DTO tidak lagi membawa `catatan`. Kedua cabang paginasi memakai mapper yang sama. | `absensi.ts` `mapEffectiveDayToDto` |
| Detail per record | Predikat owner ada di `WHERE`. Lintas pegawai butuh `report_all` **dan** `location_detail`. Record asing, tanpa owner dan tidak ada menghasilkan respons 404 yang identik. | `absensi.ts` baris 206, `auth.ts` baris 553 |
| Akun nonaktif dan Super Admin | Nonaktif ditolak di semua jalur baca, termasuk Super Admin dengan sesi lama. Super Admin aktif memakai bypass existing. | `auth.ts` `getAttendanceAccess` |
| Admin biasa | Tanpa grant eksplisit hanya melihat data sendiri. | `auth.ts` baris 541–554 |
| Dashboard dan cache | Authorization dievaluasi sebelum cache. ID sesi atau `null` (semua) menjadi argumen sehingga masuk key. Revoke berlaku pada request berikutnya. | `statistics.ts` baris 914, 1045 |
| API | Sukses dan gagal memakai `private, no-store`. Status 500 hanya mengirim pesan umum. | `api/absensi/response.ts` |
| Audit | Payload historis diredaksi saat dibaca berdasarkan allowlist per jenis entitas, payload baru tidak memuat lokasi. | `auditLog.ts` baris 97–120 |
| Koreksi, reminder, notifikasi | `baseValues` dan event koreksi hanya berisi jam dan sumber. Pengelola non-pihak menerima DTO minimum. Tidak ada lokasi pada notifikasi. | `attendance-correction.ts` |
| Export, service worker | Tidak ada exporter absensi. Service worker hanya menyimpan aset ikon. | `public/sw.js` |

### AF-07

| Mutasi | Guard `absensi:manage` sebelum write | Audit dalam transaksi | Rollback saat audit gagal (diuji) | Error disamarkan |
| --- | --- | --- | --- | --- |
| `addAbsensiLocation` | Ya | Ya | Ya | Ya |
| `deleteAbsensiLocation` | Ya | Ya | Ya | Ya |
| `updateAbsensiConfig` | Ya | Ya | Ya | Ya |
| `createAttendanceLocation` | Ya | Ya | Ya | Ya |
| `updateAttendanceLocation` | Ya | Ya | Ya | Ya |
| `archiveAttendanceLocation` | Ya | Ya | Ya | **Tidak** (N-03) |
| Draft/publish group version (penempatan lokasi) | Ya (`requireExplicitCapability`) | Ya, tanpa daftar lokasi (N-05) | Tidak diuji | Tidak |

- `getAbsensiConfig` tidak lagi diekspor. Sebelumnya ia dapat dipanggil sebagai server action tanpa guard.
- Fallback `absensi:sync` → `manage` dihapus. `requirePermission("absensi","manage")` kini memakai guard eksplisit tanpa bypass admin biasa.
- Advisory lock bootstrap konfigurasi sesuai kebutuhan: tabel tanpa baris tidak bisa dikunci dengan row lock, dan `pg_advisory_xact_lock` dilepas otomatis saat transaksi selesai.
- Sinkronisasi absensi tidak mengalami regresi. Tidak ada pemanggil `requirePermission("absensi","sync")` di source, dan sinkronisasi Cuti ke absensi tidak melewati guard ini.

### UI dan kompatibilitas

`AttendanceLocationDetail` mengambil data hanya saat dialog dibuka (`no-store`), membatalkan request dan membuang data saat ditutup, serta punya state loading dan error. Tombol disembunyikan sesuai akses, dan server tetap menjadi penentu. `AbsensiConfigDialog` kini menangani rejection. `ClockInOutCard`, `AbsensiManager`, `AbsensiCalendar` dan widget dashboard tidak lagi menampilkan catatan atau jarak lintas pegawai. Konsistensi raw/effective dan suite Fase 1–4 terjaga. Tidak ada file Honorarium atau Cuti yang berubah. Pemeriksaan UI dilakukan lewat kode dan tes jsdom, tanpa browser atau perangkat.

## Findings

Tidak ada temuan Critical, High atau Medium pada kode A2.

### N-01 · Low · Penyebab error hilang dari log

`.catch(() => { throw new Error("Gagal …") })` pada `absensi-clock.ts` (baris 179, 204, 292, 1166, 1466) dan `attendance-management.ts` (baris 461, 518) membuang error asli tanpa mencatatnya. `attendanceError` juga tidak mencatat apa pun untuk status 500, dan log cron serta worker reminder kini hanya berisi pesan tetap. Kegagalan Clock In di production tidak dapat didiagnosis. Rekomendasi: catat nama error dan kode SQLSTATE (tanpa pesan, query atau parameter).

### N-02 · Low · Log penolakan geofence tanpa identitas aktor

`geofence-access.ts` hanya mencatat `operation` dan `reason` lewat `console.warn`. Percobaan mutasi oleh akun tertentu tidak bisa ditelusuri. Penolakan pada draft/publish group version tidak dicatat sama sekali. Tidak ada metadata sensitif yang bocor. Rekomendasi: sertakan ID aktor.

### N-03 · Low · `archiveAttendanceLocation` meneruskan error driver

Berbeda dari lima mutasi lain, action ini (`attendance-management.ts` baris 526) tidak punya `.catch`. Saat audit digagalkan, pesan yang keluar adalah `Failed query: insert into "audit_log" …`. Parameter pada jalur ini tidak memuat koordinat, hanya pengelola berizin yang bisa mencapainya, dan Next.js production menyamarkan pesan server action. Rekomendasi: samakan dengan action lain.

### N-04 · Low · Celah tes pada bukti A2

29 tes lulus dan cakupan negatifnya baik, tetapi:

- Mock database hanya membaca predikat `"kolom" = $n` dari `WHERE` dan memperlakukannya sebagai `AND`. Predikat yang berubah menjadi `OR` tidak akan terdeteksi oleh penyaringan mock.
- `transaction` mock hanya memanggil callback, sehingga atomisitas audit tidak pernah diuji untuk enam mutasi geofence.
- Redaksi SQL di `auditLog.ts` tidak punya tes sama sekali.
- Penolakan penempatan lokasi grup tidak masuk negative matrix A2, dan UI hanya diuji pada dialog detail.

Ketiga butir pertama sudah diverifikasi manual pada review ini (lihat bawah) dan berperilaku benar. Rekomendasi: jadikan tes permanen berbasis Postgres pada B1.

### N-05 · Info · Catatan tambahan

- Audit group version tidak merekam ID lokasi yang ditempatkan (perilaku lama).
- Redaksi audit bersifat fail-open untuk jenis entitas baru: cabang `else` meneruskan `detail` utuh. Fase yang menambah entitas berlokasi harus menambah cabang.
- Pemegang `report_all` yang `absensi:view`-nya direvoke dapat melihat semua rekap tetapi tidak detail lokasinya sendiri. Fail-closed.

## Permission matrix verification

Sesuai dengan matriks pada [laporan A2](A2_REPORT.md). Diverifikasi lewat pembacaan kode, tes Codex dan tes tambahan.

| Sesi/grant | Rekap raw & efektif | Detail lokasi pegawai lain | Mutasi geofence | Hasil |
| --- | --- | --- | --- | --- |
| Tanpa sesi | 401 | Ditolak | Ditolak | Sesuai |
| Staff default (termasuk `sync`) | Sendiri | 404 | Ditolak | Sesuai |
| Admin biasa tanpa grant | Sendiri | 404 | Ditolak | Sesuai |
| `report_all` | Semua | 404 | Ditolak | Sesuai |
| `location_detail` saja | Sendiri | 404 | Ditolak | Sesuai |
| `report_all` + `location_detail` | Semua | Diizinkan per record | Ditolak | Sesuai |
| `manage` | Sendiri | 404 | Diizinkan | Sesuai |
| Override revoke atas salah satu grant | Grant hilang pada request berikutnya | Ditolak | Ditolak | Sesuai |
| Akun nonaktif (termasuk `manage`/Super Admin) | Ditolak | Ditolak | Ditolak | Sesuai |
| Super Admin aktif | Semua | Diizinkan | Diizinkan | Sesuai |

## Security test results

Tes tambahan sementara dijalankan di atas Postgres in-memory (PGlite, dipasang di folder sementara di luar repo) dengan schema yang dibangkitkan dari `schema.ts` dan data sintetis. File tes dikeluarkan dari repo setelah dijalankan. **10/10 lulus**:

- Scope self pada SQL nyata, filter ID asing, array, `""`, `null`, dan string mirip injeksi.
- 404 identik byte-per-byte untuk record asing, tanpa owner dan tidak ada.
- Grant tunggal dan admin biasa tidak dapat eskalasi.
- Agregat dashboard mengikuti scope pada SQL nyata.
- Redaksi audit historis atas payload berisi koordinat, nama lokasi, jarak dan catatan. Entitas lain utuh.
- `sync` saja, admin biasa, pengelola nonaktif dan `report_all` ditolak pada enam mutasi dan penyimpanan draft grup, tanpa satu pun statement write.
- Pengelola berhasil. Bootstrap konfigurasi dua kali tetap menghasilkan satu baris.
- Audit yang sengaja digagalkan lewat trigger me-rollback keenam mutasi.

Batasan: PGlite berkoneksi tunggal, sehingga **concurrency advisory lock tidak terbukti**. Driver Neon tidak diuji.

## Regression test results

Node v22.12.0 (di bawah batas `^22.13.0`, Codex memakai v22.24.0), `DATABASE_URL` dummy loopback.

| Pemeriksaan | Hasil |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 4` | Exit 0, 581 tes / 68 file. Cocok. |
| `... vitest.mjs run a2-attendance rbac phase2 phase3 phase4 cuti honorarium --maxWorkers 4` | Exit 0, 221 tes / 30 file. Cocok. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Exit 0. |
| `node node_modules/eslint/bin/eslint.js . --no-cache` | Exit 0, 0 error, 12 warning. |
| `git diff --check b418296 23d4d37` | Exit 0. |

`next build` tidak dijalankan ulang agar `.env.local` tidak dimuat. Hasil build hanya berasal dari laporan A2.

Perubahan pada tes lama mengikuti kontrak baru (admin biasa dan `sync` tidak lagi mengelola konfigurasi, pesan error clock disamarkan) dan tidak melemahkan asersi.

## Remaining attack surfaces

Di luar scope A2, tidak diperkenalkan oleh commit ini:

1. **Admin biasa dapat memberi grant kepada dirinya sendiri.** `updateUserAccess` memakai `requireCapability("users:manage")` yang masih mem-bypass role `admin`, sehingga admin dapat menambah `report_all`, `location_detail` dan `manage` pada akunnya. Perubahan tercatat sebagai `UPDATE_USER_ACCESS`. Pembatasan "admin biasa" pada D-05 karena itu bersifat jejak audit, bukan pemisahan kewenangan. Perlu keputusan Product Owner.
2. Koordinat dan catatan historis tetap ada di tabel, payload `audit_log` fisik dan backup. Retensi 12 bulan (OD-05) belum diimplementasikan.
3. Titik lokasi kantor aktif terkirim ke semua pengguna aktif untuk preview GPS (disengaja).
4. `clockIn`/`clockOut` hanya mensyaratkan sesi dan akun aktif, tanpa capability (perilaku lama).

## Rekomendasi perbaikan

| Prioritas | Tindakan | Waktu |
| --- | --- | --- |
| 1 | N-01: logging error aman. | Sebelum rilis |
| 2 | N-02 dan N-03: ID aktor pada log penolakan, masking pada archive. | Sebelum rilis |
| 3 | N-04: tes permanen Postgres untuk scope, redaksi audit, rollback, dan concurrency konfigurasi. | B1 |
| 4 | Keputusan Product Owner atas self-grant admin. | Sebelum rilis |

## Blocker implementasi

Tidak ada.

## Blocker rollout production

1. **Inventory grant (B1).** Setelah rilis, admin biasa, pejabat, viewer dan staff hanya melihat absensi sendiri. Operator yang mengelola lokasi lewat `sync` atau role admin akan ditolak. Tidak ada preset yang memiliki `location_detail`. Tentukan pemegang `report_all`, `location_detail` dan `manage`, lalu setujui perubahan grant secara terpisah.
2. **Gate schema (AF-01, AF-13).** `vercel.json` men-deploy otomatis dari `main`, dan branch ini membawa kode yang bergantung pada migration yang status penerapannya di target belum diverifikasi. Merge ke `main` tidak boleh dilakukan sebelum ledger diperiksa.
3. **Verifikasi staging.** Postgres/Neon nyata, concurrency konfigurasi, role aktual, dan konsumen API di luar repo.

Risiko selama menunggu: `origin/main` masih mengizinkan `absensi:sync` (ada pada preset staff) menambah, menghapus dan mengubah geofence, mengekspor `getAbsensiConfig` tanpa guard, dan menampilkan rekap semua pegawai kepada setiap pemegang `absensi:view`. Exposure nyata bergantung pada grant live. Product Owner dapat mempertimbangkan percepatan B1, atau pencabutan sementara `absensi:sync` dari role yang tidak berhak sebagai mitigasi AF-07 (perlu persetujuan, tidak dilakukan dalam review ini).

## Readiness B1

**Siap dari sisi A2, menunggu persetujuan Product Owner.** Masukkan ke B1: inventory grant di atas, ledger 0083–0089 termasuk nama constraint R-05, dan tes permanen N-04. B1 dan C1 tidak dimulai dalam review ini.
