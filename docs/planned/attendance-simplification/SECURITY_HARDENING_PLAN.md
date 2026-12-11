# Rencana keamanan Gate A dan release

## AF-06 — Scope raw dan efektif

Verifikasi source independen. Route list/stats meneruskan filter ke action raw. Action mengecek absensi:view, menerapkan userId hanya saat tersedia dan tidak mengikatnya ke sesi. List memilih jam, catatan dan jarak, tanpa memilih lat/lng. Jalur efektif sudah menolak userId asing untuk scope mine. Periksa bentuk proyeksi API dan sumber lain sebelum menyamakan kebijakan. [List/stats](../../../src/server/actions/absensi.ts) · [List API](../../../src/app/api/absensi/route.ts) · [Stats API](../../../src/app/api/absensi/stats/route.ts)

Gunakan getAttendanceAccess untuk scope di server. Self dibatasi session user di query. Akses rekap lintas pegawai melalui report_all eksplisit. Metadata sensitif pada detail lintas pegawai memerlukan kewenangan khusus. Usulan teknis adalah grant dedicated location_detail bersama report_all efektif, dengan lifecycle grant dan perlakuan super admin eksplisit. Report-all, manage dan lokasi adalah izin terpisah. Redact jarak, catatan lokasi, alamat, koordinat dan metadata sensitif dari list/stats/export, cache, HTML/API umum dan notifikasi. Raw historis linked/unlinked tetap tersedia bagi akses yang berizin. Inventaris konsumen dashboard, API, export dan cache.

## AF-07 — Mutasi geofence

Action addAbsensiLocation, deleteAbsensiLocation dan updateAbsensiConfig menerima absensi:sync. Role staff default memuat capability itu. Exposure organisasi bergantung pada grant live dan rollout. Gate A menghapus otorisasi mutasi oleh sync dan memerlukan capability pengelolaan efektif, termasuk lokasi, radius dan threshold akurasi. Validasi permission sebelum write, audit perubahan sukses dan akses ditolak tanpa koordinat. Inventaris grant custom dan operator sah sebelum perubahan role persisten. [Mutasi](../../../src/server/actions/absensi-clock.ts) · [Role](../../../src/lib/rbac/capabilities.ts)

## Verifikasi

Uji role staff, viewer, admin biasa tanpa grant, pengelola, report-all, akses detail lokasi, owner, super admin dan sesi nonaktif. Cakup request dengan dan tanpa userId, filtered stats, direct action, export, RBAC override dan cache isolasi. Setiap mutasi legacy oleh sync-only harus ditolak tanpa write. Uji audit, sanitasi telemetry dan purge koordinat >12 bulan pada legacy lat/lng, metadata lokasi, event/audit payload, cache ekspor, dan kebijakan backup/restore. Hapus atau generalisasi alamat, jarak, place ID dan pasangan lokasi yang dapat merekonstruksi lokasi pribadi. Simpan hasil per hari tetap terbaca. Provider menerima koordinat minimum tanpa identitas pegawai atau keterangan. Bukti privacy/provider dan perangkat wajib sebelum aktivasi. [Runbook](DEPLOYMENT_RUNBOOK.md)
