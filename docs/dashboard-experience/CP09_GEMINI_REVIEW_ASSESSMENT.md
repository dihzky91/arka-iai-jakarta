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
