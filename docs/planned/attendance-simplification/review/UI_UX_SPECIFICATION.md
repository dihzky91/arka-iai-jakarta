# UI/UX Specification — Smart Attendance

Spesifikasi untuk implementasi frontend setelah gate dibuka. Tidak ada perubahan UI pada tahap review. Spesifikasi ini melanjutkan standar [UI_UX lama](../../attendance-notifications/UI_UX.md) dan menggantikan bagian F2 (Roster, draf/terbit) sesuai arsitektur baru.

Semua label Bahasa Indonesia. Semua jam WIB dengan `tabular-nums`. Tanggal memakai `formatTanggal`/`formatTanggalPendek`/`formatTanggalWaktuJakarta` ([utils.ts:151-189](../../../../src/lib/utils.ts#L151)), bukan ISO mentah. Istilah "Work date" diganti **"Tanggal kerja"**.

## 1. Fondasi design system (existing, wajib reuse)

| Elemen | Sumber | Aturan |
| --- | --- | --- |
| Shell & header | [DashboardShell](../../../../src/components/layout/DashboardShell.tsx), [Header](../../../../src/components/layout/Header.tsx) | Header adaptif sticky dengan `env(safe-area-inset-top)`. Halaman tidak membuat header sendiri. |
| Halaman | [PageWrapper](../../../../src/components/layout/PageWrapper.tsx) | `title`, `description`, `action`, `backHref`. Satu `h1`. |
| Bottom nav | [MobileBottomNav](../../../../src/components/layout/MobileBottomNav.tsx) | Absensi sudah shortcut. Konten bawah memakai `pb-(--mobile-nav-clearance)` dari shell. Jangan menambah elemen `fixed bottom` tanpa clearance. |
| Primitives | `src/components/ui/*` | Button, Card, Badge (`success`/`warning`), Dialog, AlertDialog, Drawer, MobileBottomSheet, Tabs, Select, Input, Textarea, Switch, Checkbox, DataTable, Skeleton, EmptyState, MobileStatusBadge, RouteLoadingSkeleton, Sonner. |
| Token | [globals.css](../../../../src/styles/globals.css) | `bg-card`, `text-muted-foreground`, `border-border`, `primary`, `destructive`, `success`, `warning`. **Dilarang** warna hardcoded (`bg-green-100`, `bg-emerald-600`, `#0f4c81`). |
| Tipografi | Inter / Outfit, root 14.4 px, input mobile 16 px | Judul halaman dari PageWrapper. Section `text-base font-semibold`. Angka jam `text-2xl font-semibold tabular-nums` pada kartu clock. |
| Spacing | `space-y-4 sm:space-y-6`, `gap-2/3/4` | Kartu `Card` existing (`rounded-[24px]`). |
| Breakpoint | `sm` 40rem, `md` 48rem, `lg` 64rem | Mobile cards `md:hidden`, tabel `hidden md:block`, satu sumber data. |
| Dark mode | `.dark` + `data-theme` | Uji Ocean (terang), satu tema terang alternatif, Midnight/Obsidian. |
| Status | [MobileStatusBadge](../../../../src/components/ui/mobile-status-badge.tsx) | Satu peta status absensi bersama (lihat §3.0). Teks selalu menyertai warna. |

## 2. Temuan UI existing

| ID | Masalah | Bukti | Tindakan |
| --- | --- | --- | --- |
| UX-01 | Warna status hanya mode terang | [AbsensiCalendar.tsx:28-36](../../../../src/components/absensi/AbsensiCalendar.tsx#L28), [ClockInOutCard.tsx:512](../../../../src/components/absensi/ClockInOutCard.tsx#L512), [:526](../../../../src/components/absensi/ClockInOutCard.tsx#L526) | Peta status bersama §3.0 |
| UX-02 | Error tampil sebagai kosong | [AbsensiCalendar.tsx:63-82](../../../../src/components/absensi/AbsensiCalendar.tsx#L63), [AbsensiStats.tsx:56](../../../../src/components/absensi/AbsensiStats.tsx#L56), [ClockInOutCard.tsx:114-116](../../../../src/components/absensi/ClockInOutCard.tsx#L114) | State error eksplisit §2.1 |
| UX-03 | Kelola monolitik (2.019 baris, ±60 state, satu `isPending`) | [AttendanceManagement.tsx:149-240](../../../../src/components/absensi/AttendanceManagement.tsx#L149) | Sub-route per entitas §3.5–3.8 |
| UX-04 | Publish tanpa konfirmasi, hapus lokasi tanpa konfirmasi | [AttendanceManagement.tsx:1218-1230](../../../../src/components/absensi/AttendanceManagement.tsx#L1218), [AbsensiConfigDialog.tsx:439-448](../../../../src/components/absensi/AbsensiConfigDialog.tsx#L439) | Preview dampak + AlertDialog |
| UX-05 | Kontrol tanpa label | [AttendanceManagement.tsx:1245-1267](../../../../src/components/absensi/AttendanceManagement.tsx#L1245), [:1388-1428](../../../../src/components/absensi/AttendanceManagement.tsx#L1388), [ClockInOutCard.tsx:495](../../../../src/components/absensi/ClockInOutCard.tsx#L495), [AbsensiManager.tsx:180-202](../../../../src/components/absensi/AbsensiManager.tsx#L180) | `Label` + `aria-label` |
| UX-06 | Validasi hanya toast | [AttendanceCorrectionForm.tsx:144-160](../../../../src/components/absensi/AttendanceCorrectionForm.tsx#L144) | Error inline + `aria-describedby` + fokus error pertama |
| UX-07 | GPS: pesan generik, koordinat basi, tanpa visual radius | [ClockInOutCard.tsx:132-152](../../../../src/components/absensi/ClockInOutCard.tsx#L132), [:262-265](../../../../src/components/absensi/ClockInOutCard.tsx#L262) | §3.1 |
| UX-08 | Dua editor lokasi | [AbsensiConfigDialog.tsx](../../../../src/components/absensi/AbsensiConfigDialog.tsx), [AttendanceManagement.tsx:1852-1903](../../../../src/components/absensi/AttendanceManagement.tsx#L1852) | Satu Location Pool §3.7 |
| UX-09 | Hierarki `/absensi` padat, tanggal ISO, "Work date" | [AbsensiManager.tsx:528-591](../../../../src/components/absensi/AbsensiManager.tsx#L528), [:299](../../../../src/components/absensi/AbsensiManager.tsx#L299) | §3.1–3.3 |
| UX-10 | Tombol `size="sm"` < 44 px, badge 9 px, "hari ini" waktu perangkat | [AbsensiCalendar.tsx:147](../../../../src/components/absensi/AbsensiCalendar.tsx#L147), [:170](../../../../src/components/absensi/AbsensiCalendar.tsx#L170) | Target sentuh 44 px, tanggal WIB dari server |

### 2.1 Pola state bersama (berlaku semua layar)

| State | Tampilan |
| --- | --- |
| Loading awal | `Skeleton` berbentuk konten akhir (kartu di mobile, baris tabel di desktop), `role="status"`, `motion-reduce` |
| Kosong pertama kali | `EmptyState` dengan ikon, judul, deskripsi dan aksi utama bila ada |
| Filter tanpa hasil | `EmptyState` varian ringkas + "Reset filter" |
| Gagal memuat | Card `border-destructive/40`: "Data gagal dimuat." + "Coba lagi". **Tidak pernah** tampil sebagai kosong. |
| Mutasi pending | Tombol pemicu `disabled` + spinner + teks ("Menyimpan…"). State pending per aksi, bukan global. |
| Mutasi sukses | Toast Sonner + data diperbarui |
| Mutasi gagal | Form tetap terisi, error inline di field terkait, toast hanya untuk error non-field |
| Offline | Banner "Tidak ada koneksi. Absensi belum dapat dicatat." Tombol clock nonaktif. |

## 3. Spesifikasi layar

### 3.0 Peta status absensi bersama

Satu modul `attendance-status.ts` (frontend) memetakan status → label + tone existing MobileStatusBadge (`success`, `pending`, `rejected`, `draft`, `cancelled`, `processing`; [mobile-status-badge.tsx:5-12](../../../../src/components/ui/mobile-status-badge.tsx#L5)). Label teks bersifat otoritatif. Ikon bawaan tone boleh diganti bila maknanya menyesatkan (mis. ikon "rejected" untuk Tidak hadir).

| Status | Label | Tone |
| --- | --- | --- |
| hadir tepat waktu | Hadir | success |
| terlambat | Terlambat {n} mnt | pending |
| di luar jadwal | Hadir di luar jadwal | processing |
| belum pulang | Belum pulang | draft |
| libur / off | Libur | cancelled |
| cuti / izin | Cuti / Izin | processing |
| tidak hadir | Tidak hadir | rejected |
| lokasi tidak terverifikasi | Lokasi tidak terverifikasi | pending (badge sekunder) |
| dikoreksi | Dikoreksi | processing (badge sekunder) |

### 3.1 Clock In/Out — `/absensi` (bagian atas)

**Tujuan:** satu aksi utama yang jelas dalam ≤3 ketukan.

**Struktur kartu (mobile, urutan prioritas):**
1. Baris konteks: "Hari ini · Senin, 15 Desember 2026". Bila tanggal kerja ≠ kalender: "Tanggal kerja: Minggu, 14 Desember".
2. Jadwal: "Weekday · 09.00–16.00". Status: Libur / Di luar jadwal / Tidak terjadwal. Bila jam pulang berubah di sesi terbuka: info inline "Jam pulang diperbarui menjadi 15.00 oleh admin."
3. Jam aktual: Masuk `08.52` · Pulang `—`, besar dan `tabular-nums`, dengan badge status.
4. **Pemilih mode** untuk sisi yang akan dicatat (segmented control 3 opsi, `min-h-14`, `aria-pressed`): WFO, WFH, Dinas Luar. Hanya mode yang diizinkan grup. Default: mode sisi masuk untuk pulang.
5. **Panel lokasi** (hanya bila diperlukan):
   - WFO: status GPS otomatis dimulai saat mode WFO dipilih (bukan saat mount). State: "Mencari lokasi…", "Dalam radius Kantor Pusat (42 m)", "Di luar radius (1,2 km dari Kantor Pusat)", "Akurasi rendah (±250 m). Coba di area terbuka.", "Izin lokasi ditolak" + tautan panduan, "Lokasi tidak tersedia" + "Coba lagi".
   - WFH/DL: GPS dicoba di latar. Gagal → teks netral "Lokasi tidak terverifikasi. Absensi tetap dapat dicatat dengan keterangan."
6. **Keterangan** (`Textarea`, `Label` terlihat): wajib untuk WFH/DL, helper "Wajib untuk WFH dan Dinas Luar", error inline. Terpisah per sisi.
7. **Referensi Penugasan** (hanya Dinas Luar): `Select` opsional "Tautkan penugasan (opsional)" berisi saran hari ini dengan jam dan status. Opsi "Tanpa referensi". Tidak memblokir.
8. **Tombol utama** lebar penuh `h-12`: "Catat Masuk" atau "Catat Pulang", warna `primary`. Disabled dengan alasan tertulis di bawah tombol (mis. "Aktifkan lokasi untuk WFO"). Setelah pulang: kartu ringkas "Absensi hari ini selesai".

**Perilaku.**
- Posisi GPS berumur >2 menit diambil ulang otomatis saat menekan tombol.
- Pesan error server ditampilkan inline di kartu, bukan hanya toast.
- Overlay sukses existing dipertahankan (sudah menghormati `prefers-reduced-motion`).
- Desktop: kartu kiri (maks `max-w-xl`), ringkasan minggu ini di kanan pada `lg`.
- Tidak ada peta pada alur clock (hemat data, privasi).

### 3.2 Jadwal Saya — `/absensi` tab "Jadwal"

- Daftar 14 hari ke depan per tanggal: hari, tanggal, shift + jam, atau Libur/Cuti/Override. Badge "Diubah" bila override, dengan alasan pada expand.
- Mobile: daftar kartu ringkas. Desktop: tabel atau grid minggu.
- Empty: "Anda belum terdaftar di grup absensi. Hubungi admin."
- Tidak ada aksi ubah untuk pegawai.

### 3.3 Riwayat Absensi — `/absensi` tab "Riwayat"

- Menggabungkan Rekap Efektif dan Kalender. Rekap Raw dan Statistik pindah ke Rekap Absensi admin (§3.10).
- Filter bulan (tombol prev/next dengan `aria-label` "Bulan sebelumnya/berikutnya") + toggle tampilan Daftar/Kalender.
- Item: tanggal (format pendek), masuk/pulang + mode masing-masing, badge status, badge "Dikoreksi"/"Lokasi tidak terverifikasi".
- Aksi baris: "Ajukan koreksi" bila tanggal ≤30 hari dan belum ada pengajuan pending.
- Kalender: "hari ini" berdasarkan WIB dari server. Badge minimal 11 px. Ketuk tanggal membuka Drawer detail.
- Koordinat **tidak** ditampilkan. Detail lokasi berupa nama lokasi kantor atau "Di luar lokasi terdaftar".

### 3.4 Koreksi Absensi — `/absensi/koreksi`, `/baru`, `/[requestId]`

**Daftar:** Tabs "Pengajuan Saya" dan "Perlu Persetujuan" (hanya approver). Pengelola mendapat tab "Perlu Penetapan Approver" (AF-10). Kartu: tanggal kerja, sisi yang dikoreksi, status, approver. Skeleton awal, EmptyState, error dengan retry.

**Form baru:**
1. Tanggal kerja (`Input type=date`, batas bawah hari ini −29, batas atas hari ini, helper "Maksimal 30 hari ke belakang").
2. Nilai saat ini per sisi (read-only).
3. Checkbox sisi: Masuk, Pulang. Masing-masing memunculkan input jam (dan tanggal pulang untuk lintas hari).
4. Alasan (`Textarea`, wajib, 10–500 karakter, counter).
5. Ringkasan sebelum → sesudah, lalu "Ajukan".
6. Validasi inline + fokus error pertama. Form dipertahankan bila server menolak.

**Detail:** Kolom Sebelum / Usulan / Efektif. Timeline mengikuti [CutiApprovalTimeline](../../../../src/components/cuti/CutiApprovalTimeline.tsx). Aksi kontekstual:
- Pemohon (pending): "Batalkan" (AlertDialog).
- Approver (pending): "Setujui", "Tolak" (alasan wajib). Bila `STALE_BASE` saat approve: banner "Data absensi berubah. Muat ulang dan tinjau pengajuan." dengan "Tolak" tetap aktif.
- Pengelola: "Ganti approver" (Dialog, Select approver eligible, alasan wajib). Disembunyikan bila pengelola = pemohon.
- Status terminal: navigasi saja.

### 3.5 Shift Pool — `/absensi/kelola/shift`

- Daftar: nama, jam masuk–pulang, jumlah grup pemakai, status. Mobile cards, desktop tabel.
- Tambah/Ubah: Dialog dengan nama, jam masuk, jam pulang (input `time` 24 jam), aktif. Lintas hari hanya tampil read-only untuk shift existing yang memakainya.
- **Preview dampak** sebelum simpan untuk shift yang dipakai: "Dipakai 2 grup · 11 pegawai. Berlaku mulai: Sekarang / Besok / Tanggal…". Bila "Sekarang": "3 pegawai sedang dalam sesi. Jam pulang mereka akan berubah menjadi 15.00." Konfirmasi dengan tombol "Simpan perubahan".
- Peringatan jendela scheduler (§5.1 rekomendasi) bila jam di luar jendela.
- Riwayat perubahan: Drawer berisi tanggal berlaku, nilai lama → baru, aktor. Nomor versi tidak ditampilkan.
- Arsip: AlertDialog. Tidak dapat diarsipkan bila dipakai grup aktif (pesan menyebut grup).

### 3.6 Attendance Group — `/absensi/kelola/grup`, `/grup/[id]`

**Daftar:** nama, ringkasan hari kerja ("Sen–Jum 09.00–16.00"), jumlah anggota, jumlah lokasi.

**Detail grup (halaman, bukan dialog):** section berurutan:
1. **Jadwal mingguan:** 7 baris hari, masing-masing `Select` shift atau "Libur". Mobile: daftar vertikal, `Select` lebar penuh.
2. **Lokasi:** chip lokasi terpilih + "Tambah lokasi" (Select dari pool).
3. **Mode diizinkan:** tiga Switch berlabel. Switch "WFO wajib GPS" (default aktif).
4. **Approver koreksi:** Select pegawai eligible.
5. **Anggota:** daftar dengan tanggal mulai. "Tambah anggota" membuka Dialog (pegawai, mulai berlaku). Pegawai yang sudah punya grup ditandai "Akan dipindah dari Grup X". "Akhiri keanggotaan" dengan AlertDialog.

**Simpan:** satu tombol sticky di bawah (di atas bottom nav, dengan clearance) "Simpan perubahan" → Dialog pilihan "Mulai berlaku" + preview dampak (jumlah pegawai, sesi terbuka terdampak, tanggal yang berubah). Tidak ada draft/terbit.

### 3.7 Location Pool — `/absensi/kelola/lokasi`

- Daftar kartu: nama, alamat, radius, jumlah grup pemakai, status.
- Editor (halaman `/lokasi/[id]` atau Drawer pada desktop, halaman penuh pada mobile):
  1. Pencarian alamat (`Input` + daftar hasil, debounce 400 ms, min 3 karakter, `aria-live` untuk jumlah hasil, keyboard ↑/↓/Enter). State: mencari, tanpa hasil, provider gagal ("Pencarian tidak tersedia. Gunakan pin atau koordinat.").
  2. Tombol "Gunakan lokasi saya" dan "Tempel koordinat / tautan Google Maps".
  3. Peta Leaflet ([OfficeLocationMapPicker](../../../../src/components/absensi/OfficeLocationMapPicker.tsx)) tinggi `clamp(240px, 40vh, 420px)`, pin draggable, lingkaran radius. Warna pin/lingkaran dari token `--primary`. Atribusi OSM lengkap dengan tautan.
  4. Slider + input angka radius (25–1.000 m) sinkron.
  5. Nama lokasi, alamat (terisi dari hasil pencarian, dapat diedit).
- Arsip dengan AlertDialog yang menyebut grup pemakai. Tidak ada hard delete.
- Atribusi provider pencarian ditampilkan di bawah daftar hasil sesuai terms.

### 3.8 Schedule Override — `/absensi/kelola/override`

- Filter: rentang tanggal (default 14 hari ke depan), grup, pegawai.
- Daftar per tanggal (mobile) / tabel (desktop): pegawai, tanggal, jenis (Masuk dengan shift / Libur / Hari pengganti), alasan, dibuat oleh.
- "Tambah override" Dialog:
  - Pegawai (satu atau beberapa), tanggal, jenis.
  - Masuk → pilih shift. Libur → tanpa shift. Hari pengganti → tanggal libur + tanggal kerja pengganti (disimpan berpasangan).
  - Alasan wajib.
  - Preview: "Jadwal Budi pada Sabtu, 20 Des: Libur → Weekend 08.00–17.00".
  - Konflik (cuti approved pada tanggal tsb) ditampilkan sebagai peringatan, tidak memblokir, dan cuti tetap berlaku (PO-02).
- Edit/hapus dengan AlertDialog untuk tanggal hari ini.

### 3.9 Persetujuan Koreksi

Bagian dari §3.4 tab "Perlu Persetujuan", mengikuti pola [CutiApproval](../../../../src/components/cuti/CutiApproval.tsx): kartu mobile dengan nama, tanggal kerja, ringkasan perubahan, umur pengajuan. Aksi cepat Setujui/Tolak di kartu membuka konfirmasi. Inbox notifikasi menautkan langsung ke detail.

### 3.10 Rekap Absensi — `/absensi/rekap` (pemegang `absensi:report_all`)

- Filter: bulan, grup, pegawai, status, "Lokasi tidak terverifikasi", "Di luar jadwal", "Dikoreksi". Mobile: filter dalam MobileBottomSheet (pola [CutiManager](../../../../src/components/cuti/CutiManager.tsx)).
- Ringkasan atas: tile Hadir, Terlambat, Tidak hadir, Cuti/Izin, Di luar jadwal (`tabular-nums`).
- Tabel desktop dengan pagination server. Kartu mobile.
- Tab sekunder "Data mentah" untuk rekap raw historis (DingTalk/manual) bagi pengguna berizin.
- Detail baris (Drawer): sisi masuk/pulang, mode, status lokasi, nama lokasi cocok, jarak, keterangan, referensi Penugasan, histori koreksi. **Koordinat** hanya untuk pemegang `absensi:manage`, satu record per tampilan, tanpa ekspor massal (OD-10).
- Ekspor CSV tanpa koordinat.

## 4. Navigasi

- Sidebar: tetap satu item "Absensi". Halaman `/absensi` memakai Tabs: **Hari ini**, **Jadwal**, **Riwayat**, **Koreksi** (badge jumlah pending untuk approver).
- Aksi PageWrapper (kanan atas desktop, menu overflow mobile): "Kelola" (`absensi:manage`), "Rekap" (`absensi:report_all`).
- `/absensi/kelola` memakai Tabs-as-links ke sub-route: Grup, Shift, Lokasi, Override. Default Grup.
- Breadcrumb: tambah label "Koreksi", "Kelola", "Rekap", "Grup", "Shift", "Lokasi", "Override" di [navigation.ts:664-711](../../../../src/components/layout/navigation.ts#L664).
- Akses halaman selalu dicek server (`getAttendanceAccess`). Gating klien hanya untuk visibilitas.

## 5. Checklist penerimaan UI

| # | Kriteria |
| --- | --- |
| U-01 | Lebar 320, 375, 768, 1280 px tanpa scroll horizontal body. Tabel boleh scroll di dalam kontainer. |
| U-02 | Ocean, satu tema terang alternatif, Midnight/Obsidian: kontras teks ≥ 4.5:1, status terbaca tanpa warna. |
| U-03 | Nol warna hardcoded di `src/components/absensi/**` (grep `bg-(green|red|emerald|blue|amber)-` dan `#[0-9a-f]{6}`). Warna status hanya lewat MobileStatusBadge/Badge/token. |
| U-04 | Setiap kontrol form punya label terhubung. Error inline dengan `aria-describedby`. Fokus ke error pertama. |
| U-05 | Dialog/Drawer: focus trap, Escape, fokus kembali ke pemicu. |
| U-06 | Target sentuh aksi utama ≥ 44 px di mobile. |
| U-07 | Setiap fetch punya state loading, kosong, error-retry yang berbeda. |
| U-08 | Tombol mutasi tidak dapat diklik ganda. Pending per aksi. |
| U-09 | PWA iOS dan Android standalone: safe area atas/bawah, bottom nav tidak menutupi tombol sticky. |
| U-10 | Izin lokasi: diminta hanya dari aksi pengguna. Ditolak → panduan, WFH/DL tetap dapat dicatat. |
| U-11 | Tanggal ditampilkan dengan format Indonesia dan "hari ini" berdasarkan WIB. |
| U-12 | `prefers-reduced-motion` dihormati di skeleton, overlay dan transisi. |
| U-13 | Keyboard-only: clock, form koreksi, pencarian lokasi dan override dapat diselesaikan. |
| U-14 | Tidak ada koordinat pegawai pada daftar atau ekspor. |

## Amandemen final

Amandemen ini berlaku untuk kontrak layar di atas. WFO default akurasi maksimum 50 m yang dapat diubah pengelola. Gagal fix/izin atau akurasi rendah memakai state terpisah dari di luar radius. Preview Smart Validation menunjukkan kasus akhir baru ≤ waktu masuk aktual, dengan konfirmasi eksplisit, alasan dan refresh saat preview stale. Jadwal, Clock dan Rekap memakai label “Hadir di Luar Jadwal” tanpa implikasi lembur. Riwayat pribadi dapat menampilkan detail lokasi sendiri, termasuk hasil reverse dan fallback, sementara detail pegawai lain membutuhkan grant lokasi khusus di server. Report_all atau manage sendiri tidak memberi akses koordinat. Tidak ada ekspor koordinat massal. Approver kosong menampilkan “Menunggu penetapan approver” dan antrean admin. Autocomplete tetap tersedia dengan input manual sebagai fallback. Gunakan adaptive header, safe area, token tema dan pola fokus ARKA. [Kontrak final](../FINAL_ARCHITECTURE.md)
