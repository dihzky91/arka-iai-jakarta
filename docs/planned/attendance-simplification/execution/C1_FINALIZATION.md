# C1 — Penyelesaian scope jadwal tetap

12 Desember 2026 WIB · Codex mengambil alih dari `3fa8823294eaae9669b3221168f963779ef44384`. Scope PO mencakup jadwal tetap grup weekday/weekend dan override individu. [Re-review checkpoint](C1_REREVIEW.md)

**Verdict C1: PASS WITH NOTES** untuk scope lokal yang disetujui, tanpa blocker fungsional tersisa pada alur yang diverifikasi. Verifikasi ini memakai action dan database sungguhan dengan sesi/data sintetis. Interaksi browser manual belum diuji.

## Perubahan

- Kelola Absensi dapat menyimpan draf jadwal tetap efektif hari ini WIB, melihat dampaknya pada pegawai/sesi, dan menerbitkan lewat token preview serta alasan. Perubahan individu work/off, hari pengganti, dan revert memakai preview/commit. Guard `absensi:manage` berlaku pada kedua langkah.
- Jalur Smart Validation C1 untuk publish roster dihapus. Tabel, resolusi jadwal published, snapshot dan action roster legacy dipertahankan. Mutasi membership dan libur grup tetap memakai kontrak legacy. Lock membership diselaraskan dengan grup agar perubahan anggota tidak melewati revalidasi publish jadwal tetap.
- Versi yang digantikan memakai status terminal `superseded`. Migrasi additive `0091` memperluas CHECK existing. FK snapshot, versi shift, lokasi, weekday dan waktu publish lama dipertahankan. Draf yang punya `published_at` juga ditolak sebagai draf baru. Versi lama tidak bisa diedit atau dipublikasikan ulang.
- Commit membangun ulang plan setelah lock grup, membandingkan affected set, mengambil lock user dan tanggal terurut, lalu menghitung kembali dampak. Validasi menjangkau template mingguan, batas versi/keanggotaan, dan tanggal work override yang telah disimpan. Audit dan perubahan jadwal ada dalam transaksi yang sama.
- Snapshot masuk dan keterlambatan historis tetap immutable. Ekspektasi pulang sesi terbuka mengikuti jadwal live, termasuk pemilihan work date overnight. Sesi selesai mempertahankan ekspektasi yang difinalisasi atau fallback snapshot lama. Cuti/izin terbaru diproyeksikan terpisah dari kewajiban snapshot.
- Loader versi mengambil satu baseline dengan lookup indeks dan transisi dalam rentang, dengan SELECT batch tanpa query per pegawai/tanggal. Template default tetap idempotent dan bisa disiapkan dengan flag manual `--default-template` setelah target menerima persetujuan.

## Operasional

Replay memakai fixture loopback disposable dengan data sintetis dan SQL 0083–0091. Salinan verifikasi tidak memuat `.env.local`. Rollback aplikasi mempertahankan struktur dan data aditif agar histori `superseded` tetap utuh. Pengembalian CHECK lama membutuhkan rencana pemulihan lifecycle terpisah jika ada row `superseded`.

B1, B1-D2 dan persetujuan production berlaku sesuai Decision Log. Pelaksanaan ini terbatas pada kode, dokumentasi dan validasi lokal. [Keputusan](../DECISION_LOG.md)

## Bukti verifikasi

- Rerun final Vitest dengan `--no-file-parallelism`, Node 24.13.0 dan PostgreSQL 18.1 loopback, exit 0, **46 lulus, 0 gagal, 0 skip**. Cakupan B1 PostgreSQL 11, C1 PostgreSQL 10, resolver 15, dan regresi pengelolaan/clock legacy 10. Golden parity 780 pasangan termasuk dalam tes C1.
- Tes publish memverifikasi draft efektif hari ini, token konfirmasi invalid, status `superseded`, snapshot masih menunjuk versi lama, dan affected set yang berubah ketika transaksi menunggu lock. Suite override mencakup work/off/revert/hari pengganti, audit rollback dan dua race writer clock.
- Typecheck, lint, dan build lokal dengan binding sintetis lulus. Suite penuh terakhir sebelum fallback Windows mencatat 616 lulus dan 1 gagal dengan EPERM saat menghapus cluster yang sudah berhenti. Rerun terfokus final 46/46 dengan fallback native menyelesaikan teardown.
- Smoke `node scripts/c1/fixture.cjs` akhir exit 0, termasuk replay, seed berulang, 780 pasangan sintetis, constraint dan lock dua sesi.
- EXPLAIN lokal dengan 10.000 versi historis mengembalikan dua baris. Lookup baseline berjalan satu kali dan scan range transisi satu kali, dengan 14 shared buffer hits pada node plan utama dibanding 30.176 pada bentuk query sebelum perubahan. Hasil fixture terukur secara lokal.
