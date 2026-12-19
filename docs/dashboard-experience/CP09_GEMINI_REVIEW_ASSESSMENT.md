# Penilaian atas laporan review Gemini (CP-09)

Setiap temuan Gemini diperiksa ulang langsung di kode HEAD `3dcd896`. Tidak ada perubahan kode pada penilaian ini; remediasi menunggu persetujuan PO.

| ID Gemini | Verifikasi | Tingkat (penilaian) | Catatan |
|---|---|---|---|
| G-01 `ppl-evaluasi/project-sync.ts` | **TERKONFIRMASI** | **P1** | Berkas `"use server"`; 7 ekspor tanpa autentikasi/otorisasi (`createProjectForKegiatan` menerima `userId` dari klien; `syncKegiatanToProject`, `archiveLinkedProject`, `syncNarasumberToProject` menulis `projects`/`project_speakers`; `getPplSummaryByProject`, `checkAllTasksCompleted`, `getProjectStatusForKegiatan` membaca). Pra-ada, kelas yang sama dengan R01. Audit R01–R03 saya hanya memeriksa folder project/kalender/statistik sehingga ini luput. Pemanggil: `kegiatan.ts`, `narasumber.ts` (server) dan `projects/[id]/page.tsx` (`getPplSummaryByProject`) |
| G-02 update/delete event dan kategori manual | **TERKONFIRMASI** | P2 | `updateCalendarEvent`/`deleteCalendarEvent` hanya memfilter `userId`; tidak ada pemanggil di luar `calendar.ts` selain `*Manual*`. Event hasil sinkronisasi sistem milik sendiri dapat diubah/dihapus, dan `category` hanya dibatasi tipe TypeScript (enum DB menerima `ujian`, `admin_jaga`, dst.), sehingga event publik palsu bertipe sistem dapat dibuat |
| G-03 task mantan anggota | **TERKONFIRMASI** | P2 | `listMyTasks()` dan query tugas di `getProjectCentricDataInternal` (statistics.ts) hanya memfilter `assigneeId`, tanpa keanggotaan project; `removeProjectMember` tidak mengosongkan `assigneeId`. Melanggar kebijakan "task mengikuti hak akses project induk" |
| G-04 `honorarium-revalidate.ts` | **TERKONFIRMASI** | P2 (cenderung P3: efek terbatas pada invalidasi cache) | `"use server"` dan ekspor `revalidateHonorariumPaths` tanpa sesi; luput dari R03 karena hanya impornya yang saya ubah |
| G-05 legacy `project_milestone` | Sebagian | **P3** | Secara kode filter memang hanya mengecualikan `project`. Namun tidak ada kode yang menulis `entitas_type='project_milestone'` ke `calendar_events`, dan di DB development/staging hanya ada 1 baris bertipe `project` (fixture) dan 0 `project_milestone`. Perbaikan defensif murah |
| G-06 `getEmbeddedProjectData` | Valid, butuh keputusan PO | P3 | Pemegang `pplEvaluasi:view` melihat ringkasan anggaran/aktivitas project terkait PPL tanpa keanggotaan. Mungkin disengaja oleh desain PPL |
| G-07 query direktori dan `canDuplicate` | Sebagian | P3/Info | Query `users` memang tetap jalan sebelum pengecekan (1 query percuma, tidak bocor). Klaim `canDuplicate` **tidak tepat**: `getCurrentUserAccess()` sudah menormalkan role admin menjadi `isSuperAdmin: true`, jadi hasilnya sama dengan `isProjectAdmin` (disarankan tetap memakai helper agar konsisten) |
| G-08 celah tes | Valid | P3 | Usulan tes tambahan masuk akal; sebagian akan ditulis bersama perbaikan G-02/G-03/G-05 |
| G-09 branch lokal `main` dan "1 statement" | Sebagian | Info | Poin 2 benar: `getProjectsReport` menjalankan 1 query data plus 1 query hak akses (bukan literal 1 statement); wording laporan akan dikoreksi. Poin 1: remote `main` tidak berubah (`5fc59cd`); branch lokal `main` di komputer PO memuat commit CP-09 tetapi belum di-push. PO perlu memastikan tidak ada `git push origin main` |
| `tsc` gagal di `.next/dev/types/routes.d.ts` | Masalah lingkungan lokal | — | Artefak generate lokal Gemini; di lingkungan saya `tsc` hanya 9 error baseline. Cukup hapus `.next/` lalu ulang |

## Pemindaian menyeluruh (heuristik, bukan bukti)
Pemindaian kasar semua berkas `"use server"` di `src/server/actions/**` menandai 43 ekspor tanpa pemanggilan autentikasi langsung di 23 berkas (mis. `absence.ts`, `partial-absence.ts`, `tft/pertanyaan.ts`, `ppl-evaluasi/responses.ts`). Banyak yang kemungkinan aman (memakai helper otorisasi lokal, atau endpoint publik berbasis token yang disengaja). Perlu audit manual per fungsi; angka ini bukan daftar kerentanan.

## Usulan remediasi (menunggu persetujuan PO)
1. G-01: pindahkan helper sinkronisasi PPL ke `src/server/lib/` (`server-only`); untuk `getPplSummaryByProject` (dipanggil dari halaman) tambahkan otorisasi keanggotaan project.
2. G-02: tambah `isNull(entitasType)` pada update/delete, allowlist kategori manual `rapat|reminder|other` di runtime, dan hapus ekspor `updateCalendarEvent`/`deleteCalendarEvent` yang tidak dipakai klien.
3. G-03: terapkan `projectVisibilityCondition` pada `listMyTasks` dan query tugas dashboard; keputusan PO apakah `removeProjectMember` juga mengosongkan `assigneeId`.
4. G-04: pindahkan `revalidateHonorariumPaths` ke lib `server-only`.
5. G-05: kecualikan `project_milestone` di feed dan `getCalendarEvents`.
6. G-06: tanyakan ke PO. G-07/G-08/G-09: perbaikan kecil, tes tambahan, koreksi wording laporan.
7. Tes penjaga baru: pindai SEMUA berkas `"use server"` dan gagalkan bila ada ekspor tanpa otorisasi yang tidak ada di allowlist eksplisit (mencegah kelas bug ini berulang).
8. Audit manual atas 43 ekspor yang ditandai heuristik, dilaporkan sebagai lampiran.

---

## Remediasi temuan Gemini (G-01 s.d. G-09) — disetujui PO

Persetujuan: seluruh item 1–7 rencana, termasuk G-03 (penugasan tugas dilepas saat anggota dikeluarkan) dan G-06 (batasi ringkasan project di modul PPL untuk non-anggota). Status di bawah adalah hasil **lokal** (belum diuji ulang di Preview).

| ID | Perbaikan | Bukti lokal |
|---|---|---|
| G-01 (P1) | `ppl-evaluasi/project-sync.ts` tinggal 2 server action (`getPplSummaryByProject`, `getProjectByKegiatanId`), keduanya kini wajib izin PPL + keanggotaan project. Enam helper tulis dipindah ke `src/server/lib/ppl-project-sync.ts` (`server-only`); pemanggil di `kegiatan.ts`/`narasumber.ts` diarahkan ke sana. `checkAllTasksCompleted` dan `getProjectStatusForKegiatan` (tanpa pemanggil) ikut pindah. | tsc, build, guard test |
| G-02 (P2) | `updateCalendarEvent`/`deleteCalendarEvent` tidak lagi diekspor; WHERE ditambah `entitas_type IS NULL`. Kategori agenda manual divalidasi saat runtime (`rapat`/`reminder`/`other`). | PG: ubah/hapus baris `disposisi` ditolak; kategori `ujian`/`admin_jaga`/`disposisi` ditolak |
| G-03 (P2) | `listMyTasks` memakai `projectVisibilityCondition`; dua query tugas di `getProjectCentricDataInternal` disyaratkan keanggotaan; `removeProjectMember` mengosongkan `assignee_id` tugas milik anggota tersebut. | PG: tugas project non-anggota tidak tampil; setelah anggota dikeluarkan assignee NULL dan tugas hilang dari daftar |
| G-04 (P2/P3) | `honorarium-revalidate` dipindah ke `src/server/lib` (`server-only`, sinkron). | build, guard test |
| G-05 (P3) | `getCalendarEvents` dan `getCalendarMonthFeed` juga menyaring `entitas_type='project_milestone'`. | PG: baris publik lama tidak muncul |
| G-06 | `getEmbeddedProjectData` dan `getProjectByKegiatanId` mengembalikan `null` untuk non-anggota. **Keputusan kebijakan**: pemegang `pplEvaluasi:view` yang bukan anggota project tidak lagi melihat ringkasan/judul project. Mudah dikembalikan bila PO tidak menghendaki. | PG: non-anggota null, anggota menerima data |
| G-07 | `getBulkInviteOptions`: query direktori pegawai dijalankan setelah cek project yang dikelola; `canDuplicate` memakai `isProjectAdmin`. | PG existing |
| G-08 | Tes baru PG (G-02, G-03 x2, G-05, G-06) dan tes tabs membaca kelas dasar dari `ui/tabs.tsx`. | 30/30 PG |
| G-09 | Klaim "laporan = 1 statement" dikoreksi: `getProjectsReport` = 1 query data + 1 query akses (tes: ≤ 2). | PG |

### Audit manual ekspor "use server" tanpa pemanggilan auth langsung (38 hasil heuristik)

Heuristik awal menandai 38 ekspor (kini 20 setelah perbaikan dan pengenalan helper auth lokal). Hasil audit per fungsi:

**Temuan nyata (diperbaiki):**
- `jadwal-otomatis/kelasOtomatis.ts::regenerateScheduleForKelas` — MENULIS ulang jadwal kelas tanpa auth → kini `requirePermission("jadwalPelatihan","manage")` (semua pemanggil sudah memerlukan izin yang sama).
- `peserta/recompute-status.ts::recomputeStatusPeserta(+ByKelas)` — menulis status peserta tanpa auth → dipindah ke `src/server/lib/peserta-recompute-status.ts` (`server-only`).
- `jadwal-otomatis/generate.ts::generateSchedule` — pembaca template kurikulum tanpa auth → dipindah ke `src/server/lib/jadwal-generate.ts` (`server-only`).
- `tft/pertanyaan.ts::saveJawaban` — INSERT jawaban untuk `pendaftarId` sembarang tanpa auth, tanpa pemanggil (kode mati) → dihapus.
- `tft/pertanyaan.ts::listPertanyaan` — kini `requireSession`; `listPertanyaanPublic` tetap publik (formulir pendaftaran) lewat fungsi privat.
- `kodeJenisSurat.ts::getKodeByJenisSurat`, `suratKeluar.ts::getNextCounter`/`getSaranKodeSurat` → `requireSession`.
- `penilaianKinerja.ts::getTemplateTotalBobot` → `requirePermission("penilaianKinerja","manage")` (selaras dengan `getTemplate`).

**Aman, didokumentasikan di allowlist guard test:** publik/berbasis token (`getKuesionerByToken`, `submitResponse`, `verifyByNoSertifikat`, `submitPendaftaranTft`, `getPeriodeTftBySlug`, `listPertanyaanPublic`, `getSuratKeluarVerificationById`) dan fungsi yang mendelegasikan ke fungsi terotorisasi (`substituteInstructor`, `listHonorariumBatches`, `generateHonorariumBatch*`, `deletePeserta`, `getGoogleSheetById`, `addProjectMembers`, `getProjectIntegrationsSummary`).

**Diputuskan PO (iya) dan dikerjakan:** halaman verifikasi QR publik tidak lagi mengembalikan/menampilkan `tujuan`, `pihakKedua`, `pihakKeduaAlamat`, dan `nilaiKerjasama`. Masih tampil: nomor, tanggal, perihal, penandatangan, status, tentang/tanggal berlaku (keputusan, MoU), dan tautan berkas final. Tautan berkas final dan "tentang" sengaja dibiarkan karena bagian dari fungsi verifikasi; tinjau bila ingin lebih ketat. Catatan asli: `getSuratKeluarVerificationById` melayani halaman verifikasi QR publik dan mengembalikan juga `tujuan`, `pihakKedua`, `pihakKeduaAlamat` dan `nilaiKerjasama` kepada siapa pun yang memegang UUID surat. UUID tidak dapat ditebak, tetapi QR yang tersebar membuka nilai kerja sama. Rekomendasi: batasi kolom publik pada nomor, perihal, tanggal, status dan pejabat.

Guard test baru `cp09-use-server-auth-guard.test.ts` memindai seluruh `src/server/actions/**` dan gagal bila ada ekspor `"use server"` tanpa auth di luar allowlist (dan bila allowlist usang).

### Tes tambahan usulan Gemini (selesai, lokal)
- Gating `searchChatReferences` untuk `surat_masuk`/`surat_keluar` + admin `role:"admin"` non-Super Admin.
- Honorarium dengan pembayaran bulan lalu dan tahun lalu (`bulanIni ≤ ytd < paidAllTime`).
Total PG lokal: 32/32; Vitest penuh 908 lulus, 0 gagal.

### Belum diuji di Preview
Atas permintaan PO (kuota Fluid Active CPU Vercel mendekati batas), tidak ada pengujian Preview/staging tambahan setelah smoke `0de493c`. Pembatasan kolom verifikasi QR dan dua tes tambahan hanya terbukti lokal.

### Verifikasi Preview `0de493c` (smoke, 5 akun sintetis, hanya baca)

Preview `dpl_8aM5fMNmR96W3JviiGuacvAD2eUL` (READY). Delapan halaman × lima akun: tidak ada HTTP non-200 maupun layar "Application error". Isolasi kalender tidak berubah dari `eb8e576`: Super Admin melihat milestone privat dan member; staff hanya milestone member; approver, finance dan korespondensi tidak melihat keduanya; baris project lama tidak terlihat siapa pun. Akses Ditolak tetap muncul untuk peran tanpa izin (`/projects` untuk approver/finance/korespondensi, `/keuangan/honorarium` untuk staff/approver/korespondensi).

**Belum diuji di Preview** (hanya lokal): perilaku `removeProjectMember` → tugas lepas, ubah/hapus agenda sinkron, ringkasan PPL non-anggota, serta halaman `/ppl-evaluasi/[id]` dengan project terhubung (fixture staging tidak memuat kegiatan PPL terhubung). Halaman `/ppl-evaluasi` dan `/projects/tugas` memuat tanpa error tetapi isinya pendek; tidak diperiksa lebih jauh.

### Re-review Gemini (3dcd896..7a2ec8c): GO untuk kode CP-09; dua catatan ringan ditutup

- **G-10 (P3):** `removeProjectMember` kini menghapus keanggotaan dan melepas `assignee_id` dalam satu `db.transaction`.
- **G-11 (Info):** guard auth `use server` kini juga gagal bila berkas memakai `export const x = async`/arrow function atau `export { } from`/`export * from`; komentar usang pada allowlist diperbarui; dokumentasi guard menegaskan bahwa ia hanya mengecek adanya pemanggilan auth, bukan hasilnya.
- Bukti lokal: tsc tanpa error baru, ESLint bersih, Vitest 909 lulus / 0 gagal, PG lokal 32/32. Tidak diuji di Preview (keputusan PO terkait kuota Vercel).
- Catatan: tes PG 32/32 dan smoke Preview `0de493c` adalah hasil dari pelaksana remediasi; reviewer independen tidak dapat menjalankannya (tanpa PG lokal/akses Preview).
