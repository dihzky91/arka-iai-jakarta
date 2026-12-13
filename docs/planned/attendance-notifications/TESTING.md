# Testing dan Regression Checklist

Daftar ini digunakan saat fase terkait diimplementasikan. Baseline Fase 0 ada di [laporan audit](AUDIT.md). Untuk setiap hasil catat commit, lingkungan, fixture, command, exit code, browser/OS bila relevan, dan bukti tanpa data pegawai asli. Vitest existing memakai jsdom. Gunakan fake clock/mocks untuk aturan deterministik, skenario Postgres nyata di Neon staging untuk constraint dan konkurensi, dan uji perangkat fisik untuk Web Push/PWA.

## Fase 0

| ID | Verifikasi | Bukti |
| --- | --- | --- |
| F0-01 | Konfirmasi baseline checkout, code path, versi dan histori SQL/journal. | SHA, source links dan ringkasan temuan. |
| F0-02 | `npm run lint -- --no-cache`, `npm run typecheck -- --incremental false`, `npm test`. | Exit code, test pass/fail, warning dan batas runtime. |
| F0-03 | Review `git diff --check`, `git status --short`, link relatif dan daftar dokumen. | Scope dokumentasi, rencana per fase, keputusan terbuka dan tracker. |

## F1 — Notification Engine, PWA, scheduler

| ID | Level | Skenario dan hasil yang harus dibuktikan |
| --- | --- | --- |
| N-01 | Unit + integrasi | Fixture semua 13 tipe, termasuk announcement bulk, chat, honorarium, cuti, persuratan dan `system` jadwal. Uji empat kombinasi in-app/push dan email existing. In-app off + push on/binding aktif tetap menghasilkan delivery. Master off, type off atau scope pilot di luar cohort menghentikan push. Inbox lama tidak di-backfill. |
| N-02 | Postgres | Dua transaksi emit dengan recipient/key sama. Tepat satu event, satu inbox eligible, satu delivery per binding, dan satu claim email engine bila email eligible. Setelah inbox dihapus/prune, replay key tetap ditekan. Kegagalan mutasi domain menggulung intent. Kegagalan intent juga membatalkan domain di jalur transaksional. Dua perubahan valid pada entity yang sama tetap terlihat. |
| N-03 | Integrasi + fisik | Subscribe dua perangkat, disable satu, hapus subscription di browser, refresh permission, renew sesi, login akun kedua di browser sama, serta logout saat offline atau autentikasi dicabut server. Cek server recheck sesi dan IDB binding sebelum display. Pengguna A tidak dapat melihat/mencabut device B. |
| N-04 | Unit + Postgres | Simulasikan overlapping claim, lease habis sebelum send, lease `sending` habis, 2xx, 404/410, 401/403, 429 retry, timeout ambigu, serta worker crash setelah provider menerima. Catat state dan pastikan fence mencegah release lama mengubah claim baru. Data expired tidak dikirim. |
| N-05 | Integrasi + fisik | Push diterima di background, tab ditutup, PWA standalone, dan dua device. Replay payload ID sama pada worker menghasilkan satu display per binding. Uji payload rusak, stale binding dan expiry. Teks lock screen tidak menunjukkan nama, isi chat, jam atau alasan. |
| N-06 | Integrasi + fisik | Ketuk notifikasi valid dengan tab app aktif/tidak ada, target tanpa entitlement, event user lain, sesi kedaluwarsa, event tanpa row inbox dan target dihapus. Buka same-origin, jalankan otorisasi route, dan redirect ke lokasi aman/fallback yang sesuai. |
| N-07 | Integrasi | Invalid endpoint, key, host provider dan redirect ditolak oleh validasi. Cek endpoint/key/secret tidak tampil pada `listMyPushDevices`, log, template SSR, atau bundle. Cek API cron menolak request tanpa token dan error dapat dipantau. |
| N-08 | Manual UI | Jalur non-admin dari Profil, Pengaturan admin, desktop/mobile/tema gelap, denied/unsupported/Home Screen, perubahan master/per tipe, pending dan error. Verifikasi permission prompt muncul dari klik dan izin browser berbeda dari preference ARKA. |

## F2 — Jadwal dan sumber attendance

| ID | Level | Skenario dan hasil yang harus dibuktikan |
| --- | --- | --- |
| A-01 | Unit | Parse tanggal/HH:mm dan work date WIB pada host timezone lain. Shift `22:00–06:00 +1` terbaca dengan benar, `00:00` dan pergantian bulan/tahun, toleransi 0/120 serta durasi invalid tertolak. |
| A-02 | Unit + Postgres | Fixed tujuh weekday dengan keadaan off, roster missing/draft/published, membership boundary `[from,to)`, gap, dua publish, concurrent group/member write, shift bertumpuk hari tetangga. Hasil deterministik dan constraints/lock mencegah overlap. |
| A-03 | Postgres | Libur nasional, cuti bersama, custom holiday, `working_override`, serta perubahan libur setelah freeze. Clock dan history memakai resolved snapshot. Jadwal mendatang boleh berubah sesuai effective date. Saldo cuti dan Kalender existing tetap lolos. |
| A-04 | Unit + integrasi | GPS tepat di batas, di luar radius, tanpa izin, dua lokasi aktif dengan nearest berbeda, lokasi diarsipkan dan lokasi milik grup lain. Uji WFO wajib/opsional GPS, WFH dan Dinas Luar dengan/ tanpa catatan. Clock-out pakai mode dan historical geofence sesuai snapshot. |
| A-05 | Postgres | Dua clock-in dan dua clock-out bersamaan, penguncian work-date, awal/akhir window, clock-out malam dari hari sebelumnya, cutover saat clock legacy sudah terbuka, serta kegagalan audit menggulung transaksi clock managed. |
| A-06 | Unit + Postgres | Clock ARKA dan manual lokal dalam satu hari, split masuk/pulang, sisi kosong, dan pulang sebelum masuk. Verifikasi precedence per sisi, provenance dan hitungan efektif orang-hari. Clock-out ARKA setelah masuk manual menulis jam pulang ke baris ARKA. Fixture historis DingTalk dengan dan tanpa `user_id` tetap terbaca di rekap raw berizin serta tidak memengaruhi rekap efektif atau clock status. |
| A-07 | Integrasi | `mine` mengabaikan/tolak user ID lain, `all` memerlukan capability, session inactive ditolak, filter bersih dengan pagination stabil. Endpoint raw lama memberi bentuk respons lama dan row unlinked yang setara. Dashboard widget dan list sesuai data efektif. Update tag menghindari tampilan stale. |
| A-08 | Staging DB | Seed dijalankan ulang pada fixture kosong dan existing multi-source. Count dan key sama, tanggal sebelum effective date tidak berubah, satu lokasi kantor utama dan site aktif yang disepakati, index plan dan query budget sesuai D-08. |
| A-09 | Manual UI | Flow shift/location/group, fixed/roster/library holiday, publish/error/conflict preview, absensi dan dashboard. Uji tampilan `Tidak dijadwalkan`, `Roster belum diterbitkan`, konflik dan tanggal pulang lintas hari. |

## F3 — Attendance Correction

| ID | Level | Skenario dan hasil yang harus dibuktikan |
| --- | --- | --- |
| C-01 | Unit + integrasi | Submit masuk/pulang/keduanya, data kosong, date invalid atau > window, alasan hilang, timestamp masa depan, shift malam, pulang lebih awal, atau pulang tanpa masuk. Validasi server dan UI menghasilkan alasan konsisten. |
| C-02 | Integrasi | Pengaju, approver aktif yang ditetapkan, approver lain, admin legacy, super admin, user inactive, dan reassign. Cegah read/update di luar scope dan self-approval. Batasi payload history untuk role terkait. |
| C-03 | Postgres | Dua request open bersamaan dan reuse `clientRequestId` dengan payload sama/berbeda. Hanya satu pengajuan open. Konflik memiliki error terdefinisi. Replay payload sama mengembalikan request sama. |
| C-04 | Postgres | Saat approve/reject/cancel bersamaan hanya ada satu transisi terminal. Simulasi kegagalan overlay, audit atau enqueue. State, riwayat, overlay, event dan audit commit/gagal bersama. |
| C-05 | Postgres | Clock atau data manual lokal berubah setelah submit. Requested side berbeda menghasilkan `STALE_BASE`, timeline dapat diproses sesuai kontrak. Data raw tidak berubah. Koreksi berikutnya dapat mengubah satu sisi tanpa menghilangkan sisi lain. |
| C-06 | Integrasi | Approve/reject/cancel/reassign mengirim recipient dan key sesuai kontrak. Overlay approved segera terlihat di kehadiran efektif/dashboard dan guard reminder. Step terminal serta notifikasi yang di-retry tidak berulang. |
| C-07 | Manual UI | Form dari detail mobile, timeline, confirm dialog, read-only terminal, error actionable, route akses langsung dan dari email/inbox/push bila kanal yang relevan tersedia. |

## F4 — Attendance Reminder

| ID | Level | Skenario dan hasil yang harus dibuktikan |
| --- | --- | --- |
| M-01 | Unit, fake clock | Shift 09.00–18.00 menghasilkan 08.55/09.30/18.05/18.30 WIB. Shift 22.00–06.00 besok menghasilkan 21.55/22.30 dan 06.05/06.30 besok. Tepat sebelum due dan tepat saat expiry tidak mengirim. |
| M-02 | Unit + integrasi | Clock-in menghapus eligibility tahap masuk, clock-out menghapus tahap pulang, termasuk sisi dari manual lokal atau koreksi. Baris historis DingTalk tidak menahan reminder. Clock-in kosong dengan clock-out ada menahan out dan membiarkan evaluasi in sesuai aturan tahap. |
| M-03 | Integrasi | Weekend roster kerja, off/published missing, libur nasional/cuti bersama, override, cuti approved pada weekend tanpa row projection, status izin valid, cuti pending/reject/cancel, lembur dan penugasan. Verifikasi suppression dan cakupan kerja sesuai kontrak. |
| M-04 | Postgres | Jalankan worker overlap, sekali crash sebelum/sesudah commit, dan negative race clock/approval sebelum enqueue. Satu ledger key/event. Worker push recheck ketika absensi diperbarui setelah event in-app dibuat. |
| M-05 | Postgres | Jadwal atau group berubah sebelum due, job rebuilt tanpa duplicate, konflik jam lokal dan perubahan sebelum expiry, invalidation pending, stage expired dan same-work-date replay setelah terminal. |
| M-06 | Integrasi | Flags off, user inactive, channel off, no device, email unsupported. Dry run memberi estimasi count/reason tanpa inbox atau outbound delivery. Job inactive/flag off tidak menimbulkan backlog sebelum cutover. |
| M-07 | Staging cadence | Trigger nyata per menit, invoke yang terlewat, invokasi ganda, 401, provider throttling, backpressure dan fail/reconcile. Ukur due-to-evaluated dan provider accepted secara terpisah. Verifikasi expiry push serta biaya Neon. |
| M-08 | Manual UI | Reminder dari notification center dan device membuka work date yang benar. Kategori, badge dan CTA tetap konsisten di Bell dan daftar. Uji akses setelah login kembali dan fallback izin. |

## F5 dan regresi lintas modul

| ID | Verifikasi | Hasil yang diharapkan |
| --- | --- | --- |
| G-01 | DDL rehearsal, smoke app versi lama dengan schema baru, lalu app baru flag off. | Routes lama, auth dan legacy clock tetap jalan. Seed aman diulang, overlay/raw terbaca sesuai versi. |
| G-02 | Nonaktifkan reminder/push saat queue ada, matikan satu cohort, latihan rollback app dan recovery branch terisolasi. | Job/binding terminal tercatat, data lama dan audit tetap utuh, no double send saat dinyalakan kembali. |
| G-03 | Load staging dengan fixture representatif dan trafik paralel. | Bukti plans, p95, queue lag, indexes, resume, concurrency dan error sesuai target D-08. |
| G-04 | Canary satu siklus kerja yang mencakup kondisi jadwal normal dan libur/malam terkontrol. | Worker dan alarm berjalan, owner dapat menjelaskan gap provider, dapat hentikan flag per fitur. |
| G-05 | Review QA, recovery point, deployment/version, matrix approval, dan paket handoff. | Reviewer Codex dan pemilik menyetujui status serta environment yang bersangkutan. |
| R-01 | Persuratan, Disposisi cron/prune, project invite/update/mention, chat, pengumuman wajib baca, honorarium, jadwal, inbox unread/read/delete/link dan email yang didukung. | Perilaku baseline tetap, kecuali perubahan kanal yang disetujui pada D-02. |
| R-02 | Login, logout, passkey, redirect login, session inactive, admin lama, role dinamis dan override. | Scope session dan capability tetap, user lain tidak dapat membaca data tambahan. |
| R-03 | Cuti satu/dua tingkat dan legacy, delegasi, CC, saldo/cuti bersama, approval/cancel dan lampiran. Lembur, penugasan, dan tukar jadwal. | Data, notifikasi dan audit domain existing tetap konsisten. |
| R-04 | Jam legacy weekday/weekend, WFO/WFH/Dinas Luar, GPS, rekap raw historis dengan fixture DingTalk linked/unlinked, dashboard/cache, statistik lama. | Nilai, jumlah raw dan kontrak API lama setara untuk fixture identik. |
| R-05 | Layout, tema dan aksesibilitas sesuai matriks di bawah. | Tidak ada horizontal page scroll, kontrol bisa difokus/ditekan, label status terbaca, overlay dan safe area sesuai shell existing. |
| R-06 | `npm run lint`, `npm run typecheck`, `npm test`, dan build dengan konfigurasi staging atau dummy yang terisolasi setelah izin implementasi. | Bandingkan dengan 12 warning lint baseline dan 364 tests. Pakai Node yang memenuhi `engines`. Catat hasil dan setiap deviasi yang disetujui. |

## Matriks browser, tampilan dan role

- Desktop Chrome/Edge dan Firefox, Safari macOS pada versi yang didukung. Android Chrome di tab dan PWA. iOS/iPadOS Safari di tab serta app Home Screen yang mendukung Push. Gunakan perangkat fisik untuk permission, locked screen, background, app tertutup serta notification click. Catat OS/browser aktual. Saat layanan tidak mendukung push, uji in-app tetap berfungsi. [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- Lebar viewport 320, 375/390, 640, 768, 1024 dan ≥1440 px. Uji laptop desktop, mobile portrait, landscape bila layout tersedia pada browser, safe area atas/bawah, 200% zoom atau teks membesar, reduced motion, keyboard/Tab/Escape, dan screen reader. Minimum tema Ocean, terang alternatif, serta Midnight/Obsidian.
- Matriks auth minimum: tanpa sesi, akun inactive, staff legacy, viewer, group manager, requester, approver assigned, approver nonassigned, admin legacy, Super Admin, role dinamis dengan grant dan revoke. Uji action/route langsung serta UI, overlap cohort dan user yang pre-cutover.
- Untuk integration DB gunakan service account staging dan fixture sintetis berisi minimal kandidat dua grup, jadwal fixed, roster, shift malam, sumber campuran, cuti final dan izin valid. Tambahkan volume realistis untuk benchmark dengan persetujuan operator. Request provider staging memakai origin dan VAPID khusus staging.
