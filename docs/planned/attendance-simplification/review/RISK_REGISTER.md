> **Rekam review historis.** Keputusan dan alokasi yang berlaku ada di [Decision Log](../DECISION_LOG.md), [matriks resolusi](../REVIEW_RESOLUTION_MATRIX.md) dan [Implementation Tasks](../IMPLEMENTATION_TASKS.md).

# Risk Register

Skala: Likelihood (L) dan Impact (I) 1–5. Skor = L × I. **≥15 Critical**, 10–14 High, 5–9 Medium, ≤4 Low. Skor adalah penilaian reviewer, bukan pengukuran.

Owner: **PO** = Product Owner ARKA, **CX** = Codex, **DS** = DeepSeek, **CL** = Claude, **OP** = operator platform/database.

| ID | Risiko | L | I | Skor | Pemicu / indikator | Mitigasi | Owner | Temuan |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-01 | Merge ke `main` sebelum 0084–0089 ada di production mematahkan producer notifikasi semua modul | 3 | 5 | **15** | PR ke main dibuka sebelum checklist migrasi production | Gate G-02. Runbook migrasi → verifikasi ledger → merge. Smoke test producer pasca-deploy. | PO, CX, OP | AF-01 |
| R-02 | Kebocoran data absensi lintas pegawai via `/api/absensi` | 4 | 4 | **16** | Sudah terjadi secara struktural (pre-existing) | Unit keamanan pertama (T-SEC-01). Test RBAC nyata. | DS, CX | AF-06 |
| R-03 | Pegawai mengubah geofence lewat `absensi:sync` | 3 | 5 | **15** | Lokasi baru/radius berubah tanpa admin | Inventaris pemegang capability. Batasi aksi legacy ke `absensi:manage`. Audit log lokasi. | DS, PO | AF-07 |
| R-04 | Race edit jadwal "sekarang" vs clock-in/out menghasilkan ekspektasi pulang tidak konsisten atau deadlock | 3 | 4 | 12 | Edit massal saat jam masuk/pulang | Day lock existing, urutan lock konsisten, test Postgres nyata dengan paralelisme. | DS, CX | AF-02 |
| R-05 | Refactor snapshot merusak rekap historis atau koreksi lama | 2 | 5 | 10 | Selisih rekap sebelum/sesudah | Aditif (`final_ends_at`), golden test rekap 60 hari, snapshot lama tetap dibaca. | DS, CX | AF-02 |
| R-06 | Reminder hilang atau ganda saat cutover projection → on-demand | 3 | 3 | 9 | Selisih shadow, laporan pegawai | Key event identik, satu emitter per cohort via flag, shadow parity G-06. | DS, CX | AF-08 |
| R-07 | Scheduler eksternal tidak tepat waktu atau berhenti diam-diam | 3 | 3 | 9 | Tick hilang di log, reminder expired tanpa kirim | Spike G-05, scheduler cadangan, alert bila tidak ada tick dalam jendela. | OP, CX | AF-12 |
| R-08 | Kuota Neon Free habis → seluruh ARKA tersuspensi sampai bulan berikutnya | 2 | 5 | 10 | CU-jam bulanan > 70% di pertengahan bulan | Tick berjendela, tolak tick luar jendela tanpa DB, worker push sapuan jarang, monitoring CU mingguan. | OP, CX | AF-12 |
| R-09 | Vercel Hobby dinilai tidak sesuai ketentuan non-komersial | 2 | 4 | 8 | Peringatan dari Vercel | Konfirmasi status penggunaan (OD-07). Siapkan opsi Pro. | PO | AF-12 |
| R-10 | Salah resolusi konflik `cuti.ts` (label tahap atau fungsi hilang) | 3 | 3 | 9 | Label notifikasi tahap 1 salah pada fallback self 1-step | Resolusi tertulis di AF-13 + test khusus. | CX | AF-13 |
| R-11 | Migrasi roster → override salah petakan hari kerja | 2 | 4 | 8 | Golden parity < 100% | Inventaris dulu. Tanggal masa depan saja. Golden parity per pegawai/tanggal. | DS, CX | AF-15 |
| R-12 | Absensi di luar jadwal disalahgunakan atau dihitung sebagai hari kerja/lembur | 2 | 3 | 6 | Lonjakan sesi di luar jadwal | Penanda eksplisit, tidak masuk hitungan lembur, filter di rekap admin, keputusan OD-04. | PO, DS | AF-03 |
| R-13 | GPS akurasi buruk menolak WFO sah atau meloloskan WFO palsu | 3 | 3 | 9 | Keluhan pegawai, pola jarak di batas radius | Ambang OD-01, simpan akurasi, umur posisi ≤2 menit, mock GPS diakui sebagai batas sistem. | PO, DS | AF-04, AF-17 |
| R-14 | Geoapify mengubah terms/kuota atau tidak mengizinkan penggunaan organisasi | 2 | 2 | 4 | Error 401/429 | Proxy server dengan fallback manual. Pencarian bukan dependency simpan lokasi atau clock. | CX | AF-18 |
| R-15 | Data koordinat pegawai ditahan tanpa batas waktu | 3 | 3 | 9 | Tidak ada kebijakan retensi | OD-05: retensi disetujui, job pembersihan koordinat mentah, jarak/status tetap. | PO, CX | PO-08 |
| R-16 | Kode projection dan on-demand hidup bersamaan terlalu lama, menambah beban pemeliharaan | 3 | 2 | 6 | Cutover tertunda > 1 siklus rilis | Batas waktu cutover di tracker. Cleanup kode X1 setelah satu siklus pilot. | CX | AF-08 |
| R-17 | Regresi PWA push (binding, expiry, multi-akun) karena kirim inline | 2 | 3 | 6 | Delivery `unknown` naik, push ganda | Kirim inline memakai fungsi queue yang sama dengan fencing. Test multi-akun dan perangkat fisik. | DS | AF-12 |
| R-18 | UI Kelola baru menghilangkan kapabilitas admin yang dibutuhkan (mis. roster bergilir) | 2 | 3 | 6 | Permintaan admin setelah rilis | Override massal (multi-pegawai), konfirmasi kebutuhan roster dengan PO sebelum hapus UI roster. | CL, PO | AF-15 |
| R-19 | Approver koreksi tidak tersedia membuat pengajuan menggantung | 3 | 2 | 6 | Pending > 3 hari kerja | Tab "Perlu Penetapan Approver", reassign PO-06, notifikasi. | DS, CL | AF-10 |
| R-20 | Dokumentasi Codex dan review tidak sinkron sehingga implementer mengikuti pernyataan yang sudah dikoreksi | 3 | 2 | 6 | Handoff merujuk SS-04/SS-07 lama | Codex memperbarui paket dokumen dan DECISION_LOG sebelum S1. | CX | AF-22 |

## Risiko yang diterima sebagai batas sistem

| ID | Batas | Alasan |
| --- | --- | --- |
| B-01 | Race antara guard pra-kirim dan panggilan HTTP provider push: pegawai clock-in di detik yang sama masih bisa menerima reminder | Jendela milidetik, dampak rendah, sudah dicatat Codex |
| B-02 | Mock GPS di perangkat pegawai tidak dapat dideteksi andal dari browser | Keterbatasan platform web. Mitigasi lewat audit pola. |
| B-03 | Reminder yang tick-nya terlewat melewati expiry tidak dikirim | Sesuai PO-07 (lebih baik tidak terkirim daripada terlambat) |
| B-04 | Push dapat ditunda OS (iOS low power, Android Doze) | Di luar kendali aplikasi. Inbox in-app tetap ada. |
