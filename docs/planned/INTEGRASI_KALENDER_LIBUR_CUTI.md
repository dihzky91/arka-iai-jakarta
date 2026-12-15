# Rencana Integrasi Kalender Libur, Cuti Bersama & Fleksibilitas Toggle Saldo

> **Status:** Usulan Rencana (Menunggu review Codex / persetujuan implementasi)  
> **Tanggal:** 2026-12-15  
> **Modul Terkait:** Pengajuan Cuti (`/cuti`), Kelola Saldo Cuti (`/cuti/kelola`), Kelola Absensi (`/absensi/kelola`), Jadwal Otomatis (`national_holidays`)

---

## 1. Latar Belakang & Kondisi Saat Ini

Berdasarkan pemeriksaan implementasi berjalan:
1. **Kalender Absensi & Kalender Utama sudah membaca kedua sumber libur:**
   - Tabel `national_holidays` dan `cuti_bersama` sudah digabungkan di `src/server/lib/attendance-holidays.ts` (`resolveSharedHolidayForDate`), `src/server/actions/attendance-management.ts` (`/absensi/kelola` → tab *Kalender Libur*), dan `src/server/actions/calendar.ts`.
2. **Perhitungan hari kerja Pengajuan Cuti baru membaca `cuti_bersama`:**
   - Di `src/server/actions/cuti.ts` (`getCutiBersamaDatesForYears`), perhitungan `calculateWorkingDays` dan sinkronisasi ke `absensi_karyawan` saat ini baru mengecualikan tanggal `cuti_bersama`, belum mengecualikan `national_holidays`.
3. **Input tanggal libur masih manual:**
   - Belum ada mekanisme sinkronisasi/import kalender libur nasional & cuti bersama dari sumber eksternal.
4. **Hard-block `maksimalPotongCutiBersama` pada toggle:**
   - Di `src/server/actions/saldoCuti.ts`, `toggleMemotongSaldo` memblokir pengaktifan toggle `Potong Saldo` jika jumlah hari yang memotong saldo sudah mencapai `konfigurasi_cuti.maksimalPotongCutiBersama` (default `2`).
   - Jika terjadi perubahan kebijakan/SKB (misalnya dari 2 hari menjadi 3 atau 4 hari), admin tidak bisa langsung menyalakan toggle di tab *Cuti Bersama* dan harus mengubah angka di tab *Konfigurasi* terlebih dahulu.

---

## 2. Ruang Lingkup Rencana

### 2.1 Integrasi `national_holidays` ke Pengajuan Cuti
- Perluas helper tanggal libur di `src/server/actions/cuti.ts` (`getCutiBersamaDatesForYears` → misalnya `getHolidayDatesForYears`) agar menggabungkan tanggal dari `cuti_bersama` dan `national_holidays` untuk tahun terkait.
- Pastikan form pengajuan cuti (`getCutiFormOptions` / `CutiForm.tsx`), kalkulasi server (`previewCutiWorkingDays`, `createPengajuanCuti`), dan `syncApprovedCutiToAbsensi` memakai daftar libur gabungan tersebut sehingga libur nasional tidak pernah terhitung memotong hari cuti.

### 2.2 Deteksi / Import Kalender Libur dengan Tahap Preview & Review
- Sediakan fitur sinkronisasi/import kalender libur tahunan (misalnya dari feed `.ics` / API kalender libur nasional Indonesia) pada halaman admin.
- **Wajib melalui tahap Preview / Review (tidak langsung memotong saldo):**
  1. Sistem menampilkan daftar tanggal hasil deteksi dalam tabel preview (skip tanggal yang sudah terdaftar).
  2. Admin dapat meninjau dan mengklasifikasikan setiap tanggal: **Libur Nasional** (`national_holidays`, tidak memotong saldo) atau **Cuti Bersama** (`cuti_bersama`).
  3. Untuk entri **Cuti Bersama**, admin menentukan status **Potong Saldo** (`Ya` / `Tidak`) langsung di tabel preview sebelum disimpan.
  4. Pemotongan saldo karyawan (`saldo_cuti_tahunan`) dan pencatatan `attendance_holiday_source_history` + `markAttendanceReminderScopeDirty` hanya berjalan setelah admin mengonfirmasi simpan.

### 2.3 Toggle `Potong Saldo` sebagai Penentu Utama (Soft Guardrail)
- Ubah perilaku `maksimalPotongCutiBersama` dari *hard block* menjadi **default awal + soft warning**:
  - **Saat `toggleMemotongSaldo`:** Admin bebas menyalakan atau mematikan status `Potong Saldo` per tanggal cuti bersama (misal menambah dari 2 menjadi 3 atau 4 hari) tanpa diblokir oleh `maksimalPotongCutiBersama`.
  - **Di UI (`CutiBersamaManager.tsx`):** Jika pengaktifan toggle membuat total hari yang memotong saldo melebihi `maksimalPotongCutiBersama` pada konfigurasi, tampilkan dialog konfirmasi/peringatan (*"Total pemotongan akan melebihi batas konfigurasi X hari. Lanjutkan?"*) sebelum mengeksekusi toggle.
  - **Saat tambah manual / import baru:** `maksimalPotongCutiBersama` tetap dapat digunakan sebagai acuan default awal (atau default `false` saat import agar aman), sementara keputusan akhir tetap di tangan admin melalui toggle.
- Tambahkan pencatatan audit log yang jelas saat toggle melebihi batas konfigurasi untuk menjaga akuntabilitas HRD/Admin.

---

## 3. Area File yang Terdampak (Perkiraan)

- `src/server/actions/cuti.ts` — penggabungan `national_holidays` ke kalkulasi hari kerja cuti & sync absensi.
- `src/server/actions/saldoCuti.ts` — pelonggaran hard-block pada `toggleMemotongSaldo`, audit detail, serta action preview/import kalender libur.
- `src/components/cuti/CutiBersamaManager.tsx` — soft-warning confirmation saat toggle melebihi `maksimalPotongCutiBersama`, serta UI preview & review import kalender.
- `src/server/actions/jadwal-otomatis/holidays.ts` / `src/server/lib/attendance-holidays.ts` — reuse helper pencatatan `recordHolidaySourceHistory` & reminder dirty flag untuk `national_holidays` saat import gabungan.
- `src/__tests__/server/` — unit test untuk kalkulasi hari kerja cuti dengan `national_holidays` dan toggle cuti bersama di atas batas konfigurasi.

---

## 4. Catatan Governance & Langkah Selanjutnya

- Sesuai `AGENTS.md`, perubahan pada aturan bisnis (`maksimalPotongCutiBersama`, kalkulasi hari kerja cuti) dan desain UI perlu **review Codex / persetujuan pemilik ARKA** sebelum masuk ke tahap implementasi.
- Penentuan sumber data eksternal (API publik kalender Indonesia vs upload/URL `.ics`) diputuskan pada tahap review kontrak sebelum implementasi Bagian 2.2.
