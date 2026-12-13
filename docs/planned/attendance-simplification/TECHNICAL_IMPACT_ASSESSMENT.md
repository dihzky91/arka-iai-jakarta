> **Historis.** Klasifikasi awal sebelum review. Resolusi final ada di [Review Resolution Matrix](REVIEW_RESOLUTION_MATRIX.md).

# Dampak teknis

Status tabel adalah rekomendasi. Bukti detail ada pada [audit](CURRENT_STATE_AUDIT.md).

| Komponen | Kelas | Bukti, alasan dan dependensi | Dampak dan risiko |
| --- | --- | --- | --- |
| Schema 0084–0089 | KEEP | [Pemetaan SQL](DATABASE_IMPACT.md). Ledger dan histori existing mendasari perubahan aditif. | Drift antar lingkungan dapat menggagalkan start atau merusak rollback. |
| Shift, grup, membership | SIMPLIFY | [Admin](../../../src/server/actions/attendance-management.ts). Sederhanakan form dan jadikan satu revision efektif per perubahan jadwal yang relevan. | Membership overlap dan aturan historis harus tetap deterministik. |
| Roster draft/publish | REMOVE | [Resolver](../../../src/server/lib/attendance-schedule.ts). Ganti workflow dengan override tanggal setelah mapping data. | Roster kosong dan draft tidak boleh berubah menjadi hari kerja diam-diam. |
| Resolver dan snapshot | SIMPLIFY | [Snapshot](../../../src/server/lib/attendance-schedule.ts) dan [rekap efektif](../../../src/server/lib/attendance-effective.ts). Pisahkan fakta masuk dari ekspektasi pulang yang masih aktif. | Semua konsumen harus membaca kontrak sama, termasuk koreksi dan reminder. |
| Clock | SIMPLIFY | [Actions](../../../src/server/actions/absensi-clock.ts). Pertahankan transaksi dan lock, perluas mode/geofence per sisi. | Race edit jadwal vs clock-out serta work date overnight. |
| Koreksi | SIMPLIFY | [Actions](../../../src/server/actions/attendance-correction.ts). Pertahankan approval satu tingkat dan audit, sederhanakan jalur operasional. | Approver nonaktif dan request historis perlu penanganan. |
| Attendance reminder projection | REPLACE | [Worker](../../../src/server/lib/attendance-reminders.ts). Evaluasi on-demand memakai batch resolver dan queue global. | Perlu cadence nyata, dedup lintas cutover dan recheck sebelum send. |
| Dirty date/horizon | REMOVE | [Planner dan rebuild](../../../src/server/lib/attendance-reminders.ts). Hentikan hook hanya saat semua cohort berpindah. | Jangan tinggalkan job lama aktif atau hapus histori pengiriman. |
| Global notification | KEEP | [Engine](../../../src/server/lib/notifications.ts), [worker](../../../src/server/lib/push-delivery.ts), [binding](../../../src/server/actions/pushSubscriptions.ts). Pertahankan queue dan prefs. | Menggabungkan cadence dapat memperlambat push modul lain. |
| Penugasan | KEEP | [Domain](../../../src/server/actions/penugasan.ts). Tambah adapter lookup berizin, reuse rentang penugasan existing. | Pencocokan ambigu dan kebocoran data antar pegawai. |
| Cuti dan Kalender | KEEP | [Eligibility](../../../src/server/lib/attendance-eligibility.ts), [shared holidays](../../../src/server/lib/attendance-holidays.ts), [Cuti](../../../src/server/actions/cuti.ts). Reuse sumber resmi. | Approval/cancel pada menit yang sama dan perbedaan hari kerja cuti vs absensi. |
| Location Pool | SIMPLIFY | [Leaflet](../../../src/components/absensi/OfficeLocationMapPicker.tsx), [GPS](../../../src/components/absensi/ClockInOutCard.tsx). Reuse map dan validasi, olah hasil geocode terpisah dari clock. | Akurasi alamat dan transfer koordinat pihak ketiga. |
| Finalisasi provider | DEFER | [Kajian kuota](RESOURCE_OPTIMIZATION.md). Uji sintetis Jakarta dan review privasi. | Alamat gagal atau provider berubah tanpa jalur input manual. |
| RBAC/audit | KEEP | [Capabilities](../../../src/lib/rbac/capabilities.ts), [audit](../../../src/server/lib/audit.ts). Scope self, approver, pengelola dan report-all di server. | Audit lokasi harus dibatasi dan self-approval harus tertolak meski role tinggi. |
| PWA | KEEP | [SW](../../../public/sw.js), [push client](../../../src/lib/pwa-push.ts). Pertahankan binding, expiry, dedup dan safe click. | Uji perangkat fisik serta multi-account. |
| Scheduler absensi | REPLACE | [Route](../../../src/app/api/cron/attendance-reminders/route.ts) dan [kajian cadences](RESOURCE_OPTIMIZATION.md). Panggil evaluator pada periode yang diizinkan. | Hobby harian gagal target, jitter berdampak pada expiry. |
| Desktop/mobile | SIMPLIFY | [Kelola](../../../src/components/absensi/AttendanceManagement.tsx), [UI lama](../attendance-notifications/UI_UX.md). Gunakan PageWrapper dan primitives existing. | Regresi menu, overflow, permission dan pending state. |
| Pengujian | KEEP | [Rangkaian existing](../../../src/__tests__/server) dan [acceptance](ACCEPTANCE_CRITERIA.md). Tambah bukti race dan migrasi pada fase implementasi. | Mock tidak membuktikan lock Postgres atau pengiriman perangkat. |
| Konsumsi infra | SIMPLIFY | [Model penggunaan](RESOURCE_OPTIMIZATION.md). Utamakan batch dan waktu aktif compute. | Jadwal legacy custom dan retry global memengaruhi penghematan. |
