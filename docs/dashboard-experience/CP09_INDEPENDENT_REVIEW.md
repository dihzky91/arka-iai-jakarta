# CP-09 — Independent Technical Review

Objek: `4615b55` (kode) dan HEAD `8808c4e` (dokumen), branch `refactor/dashboard-experience`, basis `c1eb221`. Reviewer: sesi independen. Tidak ada perubahan source, production, Neon, atau merge `main`. Neon hanya dibaca (SELECT).

## Kesimpulan: CONDITIONAL GO (HOLD production)

Perbaikan F14 pada jalur baca kalender, laporan project, timesheet, pencarian chat, dan Undang Massal benar menurut diff dan lulus ulang pada PostgreSQL lokal (13 tes CP-09 lulus pada HEAD). Namun review menemukan satu temuan P2 baru (penulisan agenda tanpa otorisasi) dan verifikasi Preview/staging tidak dapat dilakukan. QA-F14 belum dapat dinyatakan CLOSED di staging.

## Verifikasi lingkungan

| Item | Hasil |
|---|---|
| Vercel Preview untuk `4615b55` / `8808c4e` | **BLOCKED**: `list_deployments` pada branch hanya memuat 3 deployment lama (terbaru `d1a3ee1`), tanpa deployment untuk kedua commit. Tidak ada deployment manual yang dipicu. QA-F09 tidak dapat dibuktikan |
| Neon staging `arka-pengembangan` (read-only) | 3 project, 4 anggota, **0 milestone**, 0 baris `calendar_events` bertipe project. Isolasi milestone dan baris legacy tidak dapat dibuktikan di staging tanpa fixture baru; hanya terbukti pada PG lokal. Indeks `project_members` ada (pkey, unique, project, user) |
| Tes lokal ulang pada HEAD | 2 file, 13 tes lulus (9 isolasi PG, 4 unit) |

## Temuan

| ID | Sev | Temuan | Rekomendasi |
|---|---|---|---|
| CP09-R01 | **P2** | `createCalendarEvent` hanya `requireSession()` lalu menyimpan `userId`, `isPublic`, `entitasType`, `entitasId` dari input. Setiap pengguna login dapat menyuntikkan agenda publik palsu ke semua orang, atau menaruh agenda ke agenda pribadi pengguna lain. Seluruh `sync*`/`remove*` (ujian, pengawas, admin jaga, jadwal admin jaga) juga hanya butuh sesi: pengguna mana pun dapat menimpa atau menghapus jadwal ujian/penugasan. Perbaikan CP-09 menutup akses tanpa sesi, bukan otorisasi | Pisahkan fungsi internal (non-`"use server"`) dari yang diekspos; untuk yang diekspos pakai capability modul terkait; paksa `userId` = sesi dan tolak `isPublic`/`entitasType` dari klien |
| CP09-R02 | P3 | `syncProjectToCalendar` dan `removeProjectCalendarEvent` tidak punya pemanggil namun tetap menjadi endpoint publik | Hapus atau jadikan internal |
| CP09-R03 | P3 | `revalidateDashboardTag(tag)` (statistics.ts) tanpa autentikasi dan tag bebas, sehingga klien dapat meng-expire cache dashboard berulang (tekanan Neon/Vercel). Pra-ada, bukan dari CP-09 | Hapus ekspor (jadikan internal) atau wajibkan sesi dan allowlist tag |
| CP09-R04 | P3 | Definisi admin ada dua: `access.isSuperAdmin` (kalender, chat) dan `getGlobalAccess().isAdmin` (project-global). Hari ini sama, tetapi berisiko drift | Satukan lewat satu helper |
| CP09-R05 | P3 (butuh PO) | Perubahan perilaku: pemegang `projects:view` non-anggota kini tidak melihat project di laporan/timesheet/chat. Sesuai kebijakan visibilitas, tetapi menghilangkan fungsi lintas-project untuk non-admin | PO konfirmasi tertulis (terkait D-1) |
| CP09-R06 | P3 | `trustedOrigins` produksi sudah memuat wildcard `https://*.devtunnels.ms` (pra-ada). Mitigasi F09 baru sudah sempit (host persis, hanya `VERCEL_ENV=preview`) | Pertimbangkan membatasi wildcard devtunnels ke non-produksi |
| CP09-R07 | Info | `bulkAddProjectMembers` membedakan pesan "tidak ditemukan" dan "tidak berhak" (enumerasi ID project) | Seragamkan pesan |
| CP09-R08 | Info | Klaim "AC-09 PASS lokal" konsisten dengan bukti; tidak ada klaim PASS staging. Konsumsi Neon/Vercel tidak terukur oleh siapa pun | Ukur dari konsol setelah preview ada |

## Area diaudit tanpa temuan

- Kondisi visibilitas SQL memakai `exists` pada `project_members` (tanpa N+1), diparameterisasi (bukan interpolasi string), dipakai bersama kalender, laporan, timesheet, chat.
- IDOR baca/ubah/hapus agenda dan `getUpcomingDeadlines` kini dibandingkan dengan sesi; `deleteCalendarEvent` tetap memfilter `userId` pada WHERE.
- Cache: feed kalender tidak di-cache lintas pengguna; agenda dashboard ber-key per pengguna. Tidak ditemukan kebocoran lintas pengguna melalui cache.
- Aksi project (`project-core/content/tasks/resources/integrations`) memakai `requireProjectMember/Role`; ringkasan integrasi aman secara transitif.
- Mitigasi `previewDeploymentOrigins`: tanpa wildcard, tanpa efek di production, input dari platform.
- Perubahan UI (aria-label, badge `text-primary-text`, AccessDenied, panel absensi) tidak mengubah aturan RBAC server.

## Checkpoint dan syarat penutupan

1. PO/Vercel membuat preview untuk HEAD; uji ulang F14/F15/F16/F17/F09/I1/I3 dengan lima akun sintetis.
2. Fixture milestone + baris legacy project di staging (butuh persetujuan PO) untuk bukti isolasi di lingkungan nyata.
3. Remediasi CP09-R01 (wajib sebelum GO), R02/R03 (disarankan), R04–R07 sesuai keputusan PO.
4. Review ChatGPT lalu persetujuan PO. Production tetap HOLD.

## Remediasi R01/R02/R03 (disetujui PO, putaran lanjutan)

| ID | Perbaikan | Status |
|---|---|---|
| R01 | `createCalendarEvent` dan seluruh `sync*`/`remove*` (disposisi, surat keluar, ujian, pengawas, admin jaga, jadwal admin jaga) dipindahkan dari `actions/calendar.ts` (`"use server"`) ke `src/server/lib/calendar-sync.ts` (`server-only`, bukan server action), sehingga tidak lagi dapat dipanggil klien. Pemanggil internal (`jadwal-ujian/*`, `disposisi.ts`, backfill) memakai modul itu setelah otorisasi modulnya sendiri. Jalur pembuatan agenda dari UI (`createManualCalendarEvent`) tetap memaksa `userId` dari sesi | Selesai |
| R02 | `syncProjectToCalendar` dan `removeProjectCalendarEvent` dihapus (tanpa pemanggil) | Selesai |
| R03 | `revalidateDashboardTag` dipindahkan ke `src/server/lib/dashboard-revalidate.ts` (`server-only`); 11 pemanggil server dan mock tes diperbarui | Selesai |

Bukti lokal: tes guard baru `cp09-internal-exports-guard.test.ts` (4 tes); Vitest penuh **903 lulus / 52 dilewati / 0 gagal**; PG lokal **23/23 lulus**; `tsc` 0 error baru; `git diff --check` bersih; `npm run build` sukses; ESLint file berubah bersih (satu error `no-control-regex` pada `attendance-workbook.ts` sudah ada sebelumnya dan tidak disentuh). Tidak ada migrasi dan tidak ada perubahan database. Verifikasi staging tetap menunggu preview (BLOCKED). R04–R07 tidak dikerjakan (menunggu keputusan PO).

## Remediasi R04–R07 (disetujui PO)

| ID | Perbaikan | Status |
|---|---|---|
| R04 | Satu definisi administrator: `isProjectAdmin({role, isSuperAdmin})` di `src/server/lib/project-visibility.ts`, dipakai `getGlobalAccess`, `isAdminSession`, kalender dan pencarian chat. Semantik tidak berubah (Super Admin atau role admin) | Selesai |
| R05 | Perilaku tidak diubah: non-anggota pemegang `projects:view` tidak melihat project di laporan/timesheet/chat. Diterima atas instruksi PO "kerjakan R04–R07"; keputusan D-1 tetap tercatat di CP09_REMEDIATION_REPORT. Tidak ada perubahan kode | Dicatat |
| R06 | Wildcard `https://*.devtunnels.ms` hanya aktif bila `NODE_ENV !== "production"`, sehingga tidak ada di build production maupun preview Vercel. Mitigasi F09 (host persis) tidak terpengaruh | Selesai |
| R07 | `bulkAddProjectMembers`: non-admin mendapat pesan yang sama untuk project tidak ada dan project yang tidak berhak dikelola; admin tetap melihat pesan "tidak ditemukan". Tes PG baru memverifikasi kesamaan pesan | Selesai |

Bukti lokal: Vitest penuh **904 lulus / 53 dilewati / 0 gagal**; PG lokal **24/24 lulus** (+1 tes R07); unit R04 +1; `tsc` 0 error baru; build sukses; `git diff --check` bersih; ESLint file berubah bersih kecuali error lama di `attendance-workbook.ts`. Tanpa migrasi atau perubahan database. Verifikasi staging tetap menunggu Preview (BLOCKED). Catatan: setelah R06, penggunaan dev tunnel hanya berfungsi pada `next dev`.

## Verifikasi Preview/staging pada `5ca3721` (R01–R07 termasuk)

Preview dibuat atas permintaan PO lewat Vercel (target preview, bukan production) dari `5ca3721`, deployment `dpl_Yp4CnaccAUimgCLPCKRHdhJE6LdR`, state READY, memakai DB staging yang sama (`arka-pengembangan`). Akses via share link; tanpa perubahan data (hanya login dan membaca halaman). Lima akun sintetis diuji secara black-box di host unik deployment.

| Butir | Hasil |
|---|---|
| QA-F09 login di host Preview unik (sebelumnya "Invalid origin") | **PASS**: kelima akun berhasil login dan masuk `/dashboard` |
| QA-F14 kalender (bulan, Agenda) memuat "CP08 QA Project privat admin" | superadmin: tampil (kontrol positif); **staff, approver, finance, correspondence: tidak tampil**. PASS |
| Daftar `/projects` | superadmin melihat project privat; staff tidak; approver/finance/correspondence Akses Ditolak |
| Detail project langsung via URL | staff: project member dan owner terbuka, project privat **Akses Ditolak**; superadmin: ketiganya terbuka (QA-F17 untuk `/projects/[id]`) |
| `/surat-keluar`, `/keuangan/honorarium`, `/sertifikat/kegiatan` | Akses Ditolak untuk peran tanpa hak (staff, approver; finance hanya honorarium terbuka; correspondence hanya surat keluar terbuka); superadmin terbuka. QA-F17 PASS |
| QA-F15 aria-label filter Projects | staff: "Filter tipe project", "Filter label project", "Urutkan project" |
| QA-F16 / axe wcag2a+aa pada `/pengumuman` dan `/projects` (staff) | 0 pelanggaran |
| QA-I2 `/absensi` finance dan correspondence | menampilkan catatan "Rekap absensi tidak tersedia…"; staff, approver, superadmin tetap menampilkan rekap |

**Belum diuji pada Preview (NOT TESTED):** log runtime `POST /absensi` Forbidden (belum diperiksa), UI menu Duplikat dan Undang Massal (QA-I1/I3 hanya terbukti lewat kode/PG lokal), isolasi milestone dan baris kalender lama di staging (staging punya 0 milestone dan 0 baris lama; butuh fixture dari PO), nominal honorarium non-nol di staging, regresi responsif 8 viewport/12 tema, PWA offline/reconnect, agenda 45 multi-hari, perangkat fisik, serta konsumsi Neon/Vercel.

Dengan bukti ini, **QA-F14 dapat diusulkan CLOSED untuk project internal pada fixture yang ada**; penutupan penuh menunggu fixture milestone/legacy atau penerimaan PO atas bukti PG lokal. QA-F09, F15, F16, F17 diusulkan CLOSED. Rekomendasi tetap CONDITIONAL GO, production HOLD.

## Verifikasi Preview `eb8e576` dengan fixture milestone dan baris kalender legacy

Fixture sintetis dijalankan PO pada branch default project `arka-pengembangan` (DB development/staging, bukan production `arka-dev`); keberadaannya saya konfirmasi lewat SELECT: 2 milestone (`CP09 MS Privat` pada project privat `…0003`, `CP09 MS Member` pada project `…0001`) dan 1 baris kalender legacy publik bertipe `project`. Preview baru dibuat dari `eb8e576` (`dpl_GKJgiibJ6xCNBz5vnCWk99BmEHqz`, READY), lima akun sintetis, tampilan Kalender (bulan Desember 2026 dan Agenda).

| Akun | CP09 MS Privat | CP09 MS Member | Legacy project publik | Project privat CP08 |
|---|---|---|---|---|
| superadmin | tampil | tampil | tidak tampil | tampil |
| staff (anggota project …0001) | **tidak tampil** | tampil | tidak tampil | tidak tampil |
| approver | tidak tampil | tidak tampil | tidak tampil | tidak tampil |
| finance | tidak tampil | tidak tampil | tidak tampil | tidak tampil |
| correspondence | tidak tampil | tidak tampil | tidak tampil | tidak tampil |

Kesimpulan: milestone mengikuti hak akses project induk, dan baris kalender legacy bertipe `project` tidak lagi bocor ke siapa pun (termasuk tidak diduplikasi untuk admin, karena project dibaca dari sumber project). **QA-F14 diusulkan CLOSED** pada fixture ini (project internal, milestone, dan baris legacy). Tambahan: tab pertama dashboard ("Ringkasan") berada di tepi kiri daftar pada lebar 768px (`justify-content: flow-start`, tidak terpotong).

Tetap NOT TESTED di Preview: log runtime `POST /absensi`, UI menu Duplikat dan Undang Massal, regresi responsif 8 viewport/12 tema, PWA offline, agenda 45 multi-hari, nominal honorarium non-nol di staging, perangkat fisik, serta konsumsi Neon/Vercel. Fixture tidak dihapus; pembersihan menunggu review independen selesai.
