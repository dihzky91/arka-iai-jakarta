# Resolusi review independen

Bukti repo ditinjau terhadap source checkpoint 4ed33ec. Detail file, baris, skenario dan severity asli ada pada [findings Claude](review/ARCHITECTURE_FINDINGS.md). Semua rekomendasi telah diberi disposisi. Status temuan di bawah membedakan dokumentasi dari pekerjaan implementasi. [Unit dan reviewer](IMPLEMENTATION_TASKS.md)

| Finding | Bukti source | Keputusan, resolusi, alasan dan dependensi | Acceptance | Owner | Status |
| --- | --- | --- | --- | --- | --- |
| AF-01|notifications.ts:128,185,208 dan vercel.json|Terima. Gate schema sebelum auto-deploy. Push off tidak melindungi emit transaksional.|Smoke producer dan versi schema lintas lingkungan, rollback kode kompatibel.|Codex B1/F1 | Direncanakan |
| AF-02|attendance-schedule.ts:132,476,727 dan attendance-reminders.ts:686|Revisi. Snapshot split dan Smart Validation OD-02, reminder read-only. Risiko race dan preview stale.|Uji edit sebelum/selama/sesudah clock, lock Postgres, alasan untuk akhir ≤ masuk.|DeepSeek C1 | Direncanakan |
| AF-03|absensi-clock.ts:928 dan 658|Terima PO-01/OD-04, satu sesi off-day, batas penutupan perlu prototipe.|Sabtu dan libur berhasil, tanpa reminder/impact payroll dan bisa pulang.|DeepSeek C2 | Direncanakan |
| AF-04|schema.ts:3028 dan absensi-clock.ts:104,1280|Terima metadata per sisi, pilih nullable existing sebagai baseline. Risiko privasi dan row legacy.|Mode campuran, fix gagal dibedakan, raw parity dan purge.|DeepSeek C2 | Direncanakan |
| AF-05|attendance-reminder-plan.ts:11 dan phase4-reminder-timing.test.ts:24|Terima. −5 existing diubah ke −15 pada jalur aktif dan fixture. Jaga expiry.|09.00 memberi 08.45, empat offset weekday/weekend dan retry.|DeepSeek D2 | Direncanakan |
| AF-06 | `absensi.ts`, `auth.ts`, `statistics.ts`, `api/absensi` | Query self memakai ID dari sesi. Akses lintas pegawai memakai `report_all`, dengan `location_detail` untuk endpoint satu record. Rekap, agregat, cache dan audit umum memakai proyeksi tersanitasi. | Uji scope, request manipulatif, histori, proyeksi, cache dan akses lokasi satu record. [Bukti A2](execution/A2_REPORT.md) · [Review A2](execution/A2_REVIEW.md) | Codex A2 | Diverifikasi review independen, rollout menunggu B1 |
| AF-07 | `geofence-access.ts`, `absensi-clock.ts`, `attendance-management.ts` | Mutasi konfigurasi legacy dan Location Pool memakai `manage` efektif. Audit sukses ditulis dalam transaksi dan penolakan tercatat tanpa payload lokasi. Inventory operator dan grant live menunggu B1. | Sync-only dan override revoke ditolak sebelum write, pengelola sah dan Super Admin aktif lulus. [Bukti A2](execution/A2_REPORT.md) · [Review A2](execution/A2_REVIEW.md) | Codex A2 | Diverifikasi review independen, rollout menunggu B1 |
| AF-08|attendance-reminder-plan.ts:195 dan attendance-reminders.ts:653|Terima kelemahan reaktivasi dan biaya rebuild. Guard jalur lama jika dipakai sebelum cutover, kemudian hentikan dirty/horizon setelah shadow.|Shift bergeser melewati expiry lama, no loss lintas cutover.|DeepSeek D2 | Direncanakan |
| AF-09|attendance-correction.ts:630–649|Terima. Stale base membatasi approve, reject menutup request dengan alasan.|Race change terhadap approve dan reject stale.|DeepSeek C3 | Direncanakan |
| AF-10|attendance-correction.ts:297,603,883,945|Revisi OD-03. Pending nullable, admin reassign audit dan revisi akses approver lama.|Submit pemohon=approver, reassign, persetujuan oleh pihak lain.|DeepSeek C3 | Direncanakan |
| AF-11|absensi-clock.ts:206, attendance-management.ts:1852, 0085 FK lokasi|Terima satu pool dan soft archive. Pertahankan geofence snapshot/histori.|Lokasi terpakai dapat diarsipkan dan riwayat terbaca.|DeepSeek C1 | Direncanakan |
| AF-12|vercel.json dan cron/attendance-reminders/route.ts|Terima spike, coverage dinamis dan CU benchmark. Absennya cron Git tidak membuktikan ketiadaan pemanggil live.|Hostinger/fallback, jitter, overnight, edit dan recovery terukur.|Codex D1 | Direncanakan |
| AF-13|cuti.ts, saldoCuti.ts, 0083 Cuti pada origin/main dan 0086 CREATE TYPE|Terima integrasi dan guard ledger. Jangan edit checksum applied; uji kompatibilitas schema.|Cuti locked dan regresi producer, replay catalog berizin.|Codex A1/B1 | Direncanakan |
| AF-14|absensi-clock.ts:74 dan seed-attendance-management.ts:54|Terima default bisnis baru, pertahankan seed kompatibilitas untuk konfigurasi existing.|Weekday/weekend target dan parity legacy sebelum cutover.|DeepSeek C1 | Direncanakan |
| AF-15|attendance-schedule.ts:464,835,603|Terima shared core dan override tanggal. Draft/roster unresolved dipetakan eksplisit.|Golden single/batch 13×60 hari, intentional delta tercatat.|DeepSeek C1 | Direncanakan |
| AF-16|0085:96 dan attendance-management.ts:1253,1350|Revisi. Pertahankan row lock, defer btree_gist sampai bukti concurrent failure|Uji lock concurrent overlap dan deteksi data drift.|DeepSeek C1 | Direncanakan |
| AF-17|ClockInOutCard.tsx:181,262,302 dan absensi-clock.ts:966|Terima pembaruan fix per aksi dan satu daftar evaluasi server. Umur GPS ditentukan di kontrak perangkat.|Fix stale memicu refresh, preview konsisten, ambang 50 m diuji.|DeepSeek C2 / Claude E1 | Direncanakan |
| AF-18|AbsensiConfigDialog.tsx:174 dan OfficeLocationMapPicker.tsx:61|Revisi. Reverse tetap target, proxy autocomplete dan atribusi. Risiko transfer/retensi menunggu verifikasi.|No secret klien, provider timeout non-blocking, fallback dan terms.|Codex D1 / Claude E1 | Direncanakan |
| AF-19|notifications.ts:183,653|Terima rapikan inbox tahap sisi setelah tercatat, usul pruning terminal setelah retensi disetujui. Tombstone dedup tetap.|Badge dan expiry tepat, replay tetap dedup setelah pruning.|DeepSeek D2 | Direncanakan |
| AF-20|0084 seed rollout dan attendance-correction.ts/lib window|Terima flag submit, pending tetap diputuskan, window berlaku saat pengajuan.|Off menolak submit tanpa mengunci request pending.|DeepSeek C3 | Direncanakan |
| AF-21|AbsensiCalendar.tsx:28,63,147 dan AttendanceManagement.tsx:149|Terima tema, error/loading/empty, WIB, subroute dan design system.|Checklist fisik, keyboard, adaptive header dan dark.|Claude E1 | Direncanakan |
| AF-22|Dokumen awal versus offset, seed, lock dan keputusan PO|Terima koreksi dokumentasi dan tandai spesifikasi lama historis.|Enam deliverable baru, seluruh keputusan berporos pada Decision Log.|Codex | Ditutup pada dokumen |

| Rekomendasi | Disposisi final | Dependensi dan rujukan |
| --- | --- | --- |
| C-01|Revisi: ledger dan compatibility gate sebelum deploy, awetkan checksum|AF-01, AF-13 |
| C-02|Revisi: versi teknis langsung simpan, lock membership existing, constraint baru kondisional|AF-02, AF-16 |
| C-03|Terima: sunset roster setelah inventory dan mapping published|AF-15 |
| C-04|Terima split snapshot, single/batch parity, reminder tanpa write|AF-02, AF-15 |
| C-05|Revisi: nullable existing sebagai pilihan awal dan off-day|AF-03, AF-04 |
| C-06|Terima koreksi stale reject serta pending tanpa approver|AF-09, AF-10 |
| C-07|Revisi: on-demand kandidat, durable queue dan coverage dinamis|AF-08, AF-12 |
| C-08|Terima: hentikan dirty/horizon setelah shadow|AF-08 |
| C-09|Terima: writer off, drop perlu approval|AF-08 |
| C-10|Terima: pertahankan queue global dan fencing|AF-01, OD-08 |
| C-11|Terima: satu tanggal dan jam teks, FK opsional, tanpa status gating|AF-04 |
| C-12|Terima: reuse Cuti, locked approval dan partial leave|AF-13, OD-09 |
| C-13|Terima: pool tunggal dan soft archive|AF-11 |
| C-14|Revisi: provider belum final, autocomplete dan reverse tetap scope|AF-18, OD-05 |
| C-15|Terima: keamanan Gate A|AF-06, AF-07 |
| C-16|Terima: pertahankan SW dan uji physical binding|PO-08, AC-08 |
| C-17|Revisi: Hostinger prioritas, coverage dinamis, alternatif gratis|AF-12, OD-06 |
| C-18|Terima dengan amandemen UI|AF-21 |
| C-19|Revisi: overlap ditolak, akhir ≤ masuk boleh dengan konfirmasi beralasan|AF-02, OD-02 |
| C-20|Terima: radius server, minimum jarak dan tie-break ID|AF-04, OD-01 |
| C-21|Terima: pasangan off/work atomik dan approved leave utuh|PO-02, OD-09 |
| C-22|Terima: preview dengan recheck dan validasi OD-02|AF-02 |
| C-23|Ganti keputusan defer: reverse post-commit tetap target|AF-18, OD-05 |
| C-24|Revisi penolakan: uji hold yang aman untuk pending sebelum provider, tanpa replay terminal|AF-08, OD-06 |
| C-25|Spiking sekarang: next-due dinamis dibanding tick ringan dan fallback|AF-12, OD-06 |
| C-26|Terima shadow satu emitter, amati kerja/akhir pekan/custom sebelum sign-off|AF-12 |
| C-27|Terima perubahan agent ke Codex/DeepSeek/Claude|Implementation Tasks |
| C-28|Terima cleanup setelah bukti dan approval terpisah|AF-13 |
| C-29|Terima model dengan global workload, marginal CU perlu diukur|AF-12, OD-08 |

Grace expiry, race setelah provider dipanggil, history drift dan penghematan infra memerlukan bukti pada gate yang relevan. [Final Architecture](FINAL_ARCHITECTURE.md) · [Acceptance](ACCEPTANCE_CRITERIA.md)

## Disposisi temuan review A1

| Finding | Resolusi | Status |
| --- | --- | --- |
| R-01 | Hotfix Cuti lintas tahun terpisah untuk menyelaraskan opsi approver dengan tahun tanggal mulai. Unit M1. | M1 belum disetujui untuk eksekusi |
| R-02 | Keputusan PO: ekspor wajib View + Export sesuai scope laporan. Kode saat ini masih mengizinkan ekspor dengan view saja dan audit PDF dengan export saja. Unit M2. | Kebijakan disetujui, M2 belum disetujui untuk eksekusi |
| R-03 | Keputusan PO: `jadwal_ujian:view` tetap membaca batch tanpa rekap finance atau ekspor otomatis. M2 perlu menetapkan perlakuan kombinasinya dengan grant export, yang saat ini meloloskan Excel batch. | Kebijakan disetujui, M2 belum disetujui untuk eksekusi |
| R-04 | Regresi entry point A2 ditambahkan dan direview. Skenario submit Cuti dan rollback emit saat submit masuk cakupan M1. | Bagian A2 selesai, gap Cuti terbuka di M1 |
| R-05 | B1 perlu mencocokkan nama FK Cuti `konfigurasi_cuti_default_approver_tahap_2_id_fkey` dari DDL inline dengan `konfigurasi_cuti_default_approver_tahap_2_id_users_id_fk` dari Drizzle berdasarkan semantik constraint. | Dicatat untuk inventory B1 |
| R-06 | Tracker menampilkan A1 selesai dan A2 siap review. Fallback approver Cuti tercatat dalam laporan review A1. | Selesai di tracker |

## Disposisi temuan review A2

| Finding | Ringkasan | Usulan unit | Status |
| --- | --- | --- | --- |
| N-01 | Penyebab error hilang dari log setelah masking. | Perbaikan sebelum rilis | Terbuka, Low |
| N-02 | Log penolakan geofence tanpa ID aktor, penempatan lokasi grup tidak dicatat. | Perbaikan sebelum rilis | Terbuka, Low |
| N-03 | `archiveAttendanceLocation` belum menyamarkan error driver. | Perbaikan sebelum rilis | Terbuka, Low |
| N-04 | Atomisitas, redaksi audit dan predikat SQL belum punya tes permanen. | B1 | Tes Postgres permanen tersedia dan masuk checklist rilis |
| N-05 | Detail audit grup, redaksi fail-open untuk entitas baru, edge `report_all` tanpa view. | C1 | Info |

Self-grant capability oleh admin biasa lewat `updateUserAccess` diterima Product Owner (A2-D1, [Decision Log](DECISION_LOG.md)). [Review A2](execution/A2_REVIEW.md)

## Disposisi temuan review B1

| Finding | Ringkasan | Status |
| --- | --- | --- |
| B-01 | Gate katalog belum mencatat selisih SQL terhadap `schema.ts` (23 CHECK, 6 urutan indeks, beda nama). | Ditutup pada dokumen setelah review ulang. Verifikasi target masih terbuka. |
| B-02 | Tes Postgres dilewati tanpa variabel fixture. | Ditutup. Checklist rilis mensyaratkan 11 lulus dan 0 dilewati. |
| B-03 | `report_all` dan rollback update konfigurasi belum diuji di Postgres. | Ditutup. Dua tes Postgres diverifikasi. |
| B-04 | Query ledger membatalkan pemeriksaan FK bila tabel ledger belum ada. | Ditutup. Blok terpisah diverifikasi. |

### Review rehearsal staging B1

| ID | Status review terakhir | Cakupan tersisa |
| --- | --- | --- |
| S-01 | Ditutup dengan catatan reproduksibilitas. Tindak lanjut S-06 ditutup. | Bukti eksekusi lama mengikuti laporan operator. |
| S-02 | Ditutup untuk restore arsip fixture sesuai B1-D1. | Restore ke Neon, ownership, ACL, volume nyata, dan target waktu pulih. |
| S-03 | Ditutup pada dokumentasi. | Diff definisi katalog live dan risiko volume. |
| S-04 | Ditutup. | Replay independen staging cocok. |
| S-05 | Ditutup. | Status approval dan bukti staging diperbarui. |
| S-06 | Ditutup. | Rollback dan retry 0086 pada replay. |
| S-07 | Ditutup berdasarkan laporan operator. | Bukti build Node 24 diterima. |

| Gate | Keputusan dan bukti berikutnya |
| --- | --- |
| B1-D2 | Mandatory release gate. Latihan rollback dua generasi yang mempertahankan AF-06/AF-07 wajib lulus sebelum merge ke `main` atau deployment. |
| B1-D3 | Conditional GO disetujui. Status kontrak, fixture dan pembukaan implementasi ditetapkan di handoff C1. |
| B1-D4 | Paket RO-DEV dan RO-PROD disiapkan. Binding, approval read-only per target, inventaris efektif RBAC, consumer eksternal dan drift aktual terbuka. |
| B1-D5 | Prioritaskan Usage dashboard. Compute, CU-hour, headroom, active duration, scale-to-zero dan dampak Development terhadap Production menunggu data. |

B1 tetap terbuka untuk bukti dan review akhir Claude. [Handoff C1](execution/C1_HANDOFF.md) · [Asesmen gate](execution/B1_FINAL_REPORT.md) · [Review Claude](execution/B1_REVIEW.md)

[Review B1](execution/B1_REVIEW.md)

### Technical review C1

| ID | Severity dan disposisi | Owner remediation |
| --- | --- | --- |
| C1-01 | High, blocker. Group-level Smart Validation efektif hari ini tertahan guard existing. | DeepSeek, C1-R01 |
| C1-02 | High, blocker. Ekspektasi checkout final belum diproyeksikan dan leave terkini menghitung ulang kewajiban historis. | DeepSeek, C1-R02 |
| C1-03 | High, blocker. Deadlock clock-out dengan edit terkonfirmasi dan revalidasi konteks/affected set belum lengkap. | DeepSeek, C1-R03 |
| C1-04 | Medium, terbuka. Secret/token, fingerprint, replay dan error contract perlu hardening. | DeepSeek, C1-R04 |
| C1-05 | Medium, terbuka. Konflik membership, parity leave dan batas volume preload perlu dibuktikan. | DeepSeek, C1-R05 |

Verdict **FAIL / REMEDIATION REQUIRED**. Codex meninjau ulang setelah DeepSeek menyerahkan diff dan bukti. Integrasi C1 dan C2 tertahan. [C1 Review](execution/C1_REVIEW.md)

### Re-review remediasi C1 pada 3fa8823

| Item | Disposisi | Tindak lanjut |
| --- | --- | --- |
| R01 | Belum lulus | DeepSeek arahkan lima action existing dan publish normal melalui Smart Validation. Codex pegang DDL state terminal `superseded`. |
| R02 | Parsial | DeepSeek tutup jalur overnight yang masih bergantung cutoff snapshot dan verifikasi proyeksi leave. |
| R03 | Parsial | Race clock/override lulus dan race affected set group terkonfirmasi. DeepSeek rebuild plan di bawah lock dan tambah race writer grup. |
| R04 | Belum lulus | DeepSeek ikat konfirmasi publish normal ke token asli dan alasan eksplisit. |
| R05 | Parsial | Golden parity lulus. DeepSeek hilangkan scan dan subplan berulang terhadap histori versi. |

Verdict **FAIL / REMEDIATION REQUIRED**. C1 tetap terbuka, C2 tertahan, dan gate B1 serta production tetap berlaku. [Re-review](execution/C1_REREVIEW.md)

### Penyelesaian scope C1-D1 oleh Codex

| Item | Disposisi pada scope PO |
| --- | --- |
| R01 | Fixed group dan override dapat efektif hari ini. Jalur roster C1 dikeluarkan. Mutasi membership/holiday legacy berada di luar Smart Validation C1. State terminal `superseded` menjaga histori. |
| R02 | Snapshot historis, ekspektasi pulang live/final dan leave terkini dipisah. |
| R03 | Plan dibangun ulang setelah group dan user lock. Race masuk/keluar terhadap override dan race anggota baru terhadap publish diuji lokal. |
| R04 | Commit memakai token asli dan alasan. No-op override diperiksa dari mutasi persisten. |
| R05 | Golden 780 dan EXPLAIN histori panjang lulus pada fixture lokal. |

Verdict **PASS WITH NOTES** untuk scope C1-D1. Bukti lokal, batas verifikasi dan gate B1/B1-D2/production tetap tercatat. [Penyelesaian C1](execution/C1_FINALIZATION.md)
