# Blueprint: Penyempurnaan Penomoran Sertifikat Brevet

> **Status:** Perencanaan  
> **Dibuat:** 2026-07-06  
> **Konteks:** Migrasi dari spreadsheet Google Sheets "NO SERTIFIKAT" ke modul Certificate Hub di Arka

---

## 1. Kondisi Saat Ini

### Apa yang Sudah Ada di Arka (Certificate Hub)

| Fitur | Status | Lokasi |
|-------|--------|--------|
| Generate batch nomor sertifikat | ✅ Ada | `/sertifikat/nomor/generate` |
| Format `{angkatan}{kodeKelas}.{serial}` | ✅ Ada | `batches.ts` |
| Global serial counter (monoton, tidak reset) | ✅ Ada | `certificate_serial_config` |
| Integrasi dengan kelas pelatihan | ✅ Ada | `certificateBatches.kelasId` → `kelasPelatihan` |
| Edit jumlah batch (tambah/kurangi) | ✅ Ada | `updateBatchQuantity` |
| Export CSV per batch | ✅ Ada | `exportBatchToCsv` |
| Rekap tahunan per program & jenis kelas | ✅ Ada | `/sertifikat/nomor/rekap` |
| Audit log setiap mutasi | ✅ Ada | `writeAuditLog` |
| CRUD Program (Brevet AB, C, BFA) | ✅ Ada | `programs.ts` |
| CRUD Jenis Kelas (Pagi=01, Siang=02, Sore=03) | ✅ Ada | `classTypes.ts` |

### Apa yang Ada di Spreadsheet (Referensi Legacy)

Spreadsheet "NO SERTIFIKAT" mencatat:
- **Per tahun** (tab 2011-2018, 2019-2022, 2023, 2024, 2025, 2026)
- **Per angkatan**: NO, ANGKATAN (misal "174 REG EKSTRA"), NOMOR (range: `17403.2727 - 17403.2741`)
- **Counter Peserta**: jumlah peserta per batch (kolom D)
- **Nomor individual peserta** (kolom F, G di sheet 2026): `0101.4067`, `0101.4081`, dll

### Format Nomor — Breakdown

```
17403.2727
│││││ ││││
│││││ └┴┴┴── Serial number (global, never reset) = 2727
│││││
│││└┴── Kode kelas: 03 = Sore/Ekstra
│││
└┴┴── Angkatan: 174
```

Variasi yang terlihat di spreadsheet:
- `17403` → Angkatan 174, Kelas 03 (Sore/Ekstra)
- `C23` → Program Brevet C, Angkatan 23 (prefix C bukan numerik)
- `22301` → Angkatan 223, Kelas 01 (Pagi)
- `BFA 11` → Program BFA, Angkatan 11 (prefix BFA)
- `0101` → Angkatan 01, Kelas 01 (format 2026 baru?)

---

## 2. Gap Analysis — Yang Perlu Ditambah/Diperbaiki

| # | Gap | Prioritas | Keterangan |
|---|-----|-----------|------------|
| 1 | Import data historis dari spreadsheet | Tinggi | Supaya rekap tahunan lengkap dari 2011 |
| 2 | Dukungan format angkatan non-numerik | Tinggi | "C23", "BFA 11" — bukan hanya 3-digit numerik |
| 3 | View "Daftar per Tahun" mirip spreadsheet | Sedang | Tab per tahun, lihat semua batch + range nomor |
| 4 | Kolom "Peserta" per nomor individual | Sedang | Mapping nomor sertifikat → nama peserta |
| 5 | Dashboard ringkasan per program | Rendah | Total sertifikat Brevet AB vs C vs BFA per tahun |
| 6 | Validasi duplikasi serial saat import | Tinggi | Pastikan data legacy tidak bentrok |
| 7 | Support mode "Catat Saja" (backdate) | Sedang | Untuk memasukkan data lama tanpa menaikkan counter |

---

## 3. Rencana Implementasi

### Fase 1 — Import Data Historis (Prioritas Tinggi)

**Tujuan:** Migrasikan seluruh data spreadsheet ke database Arka agar rekap lengkap.

#### 3.1.1 Fitur Import Batch (UI)

Tambah halaman `/sertifikat/nomor/import` dengan form:
- Upload CSV/Excel (atau input manual per batch)
- Field per baris: Tahun, Angkatan (text bebas), Program, Jenis Kelas, Jumlah Peserta, Nomor Pertama, Nomor Terakhir
- Mode: **"Catat Saja"** — tidak menaikkan serial counter (karena data historis)
- Validasi: cek nomor tidak duplikat dengan yang sudah ada

#### 3.1.2 Perubahan Schema

```typescript
// Tambah field di certificateBatches
importedAt: timestamp("imported_at"),          // null jika bukan import
importSource: varchar("import_source", { length: 100 }), // "spreadsheet_2024", dll
tahunKelulusan: integer("tahun_kelulusan"),     // tahun kelulusan/penerbitan
```

#### 3.1.3 Server Action Baru

```typescript
// src/server/actions/sertifikat/nomor/import.ts

export async function importHistoricalBatch(data: {
  tahun: number;
  angkatanLabel: string;       // "174 REG EKSTRA", "C23 REG SIANG"
  programId: string;
  classTypeId: string;
  angkatan: number;            // numerik: 174, 23, 11
  quantity: number;
  firstCertificateNumber: string;
  lastCertificateNumber: string;
  notes?: string;
}) {
  // Insert batch dengan status "active" tanpa menaikkan serial counter
  // Insert items dengan serial number yang di-extract dari nomor
  // Set importedAt = now(), importSource = "spreadsheet"
}

export async function bulkImportHistoricalBatches(batches: ImportBatchRow[]) {
  // Batch insert dalam transaksi
  // Setelah selesai, update serial counter ke MAX serial yang ada
}
```

#### 3.1.4 Checklist Fase 1

- [ ] Migration: tambah kolom `imported_at`, `import_source`, `tahun_kelulusan` di `certificate_batches`
- [ ] Server action `importHistoricalBatch`
- [ ] Server action `bulkImportHistoricalBatches`
- [ ] UI halaman `/sertifikat/nomor/import`
- [ ] Validasi: deteksi duplikat nomor sebelum insert
- [ ] Setelah import, auto-update `last_serial_number` ke MAX
- [ ] Test: import data sample dari spreadsheet 2024

---

### Fase 2 — Dukungan Format Angkatan Fleksibel (Prioritas Tinggi)

**Masalah:** Saat ini format angkatan di-pad 3 digit (`formatAngkatanPrefix`). Tapi di spreadsheet ada format:
- `174` (3 digit biasa) → `17401.xxxx`
- `C23` (prefix huruf) → `C2301.xxxx`  
- `BFA 11` (prefix program) → `BFA1101.xxxx`
- `01` (2 digit) → `0101.xxxx`

#### 3.2.1 Perubahan

Saat ini sudah ada flag `useCustomAngkatanFormat` di generate schema. Perlu di-extend:

```typescript
// Opsi 1: Free-text prefix (paling fleksibel)
const generateSchema = z.object({
  // ...existing
  angkatanPrefix: z.string().max(10).optional(), // "174", "C23", "BFA11", "01"
  // Jika diisi, pakai ini sebagai prefix literal
  // Jika tidak, fallback ke angkatan number padded 3-digit
});
```

#### 3.2.2 Update Format Logic

```typescript
function buildNumberPrefix(opts: {
  angkatan: number;
  classTypeCode: string;
  angkatanPrefix?: string;
  useCustomAngkatanFormat?: boolean;
}) {
  const prefix = opts.angkatanPrefix 
    ?? (opts.useCustomAngkatanFormat 
      ? String(opts.angkatan) 
      : String(opts.angkatan).padStart(3, "0"));
  return `${prefix}${opts.classTypeCode}`;
}
// Result: "17403", "C2301", "BFA1101", "0101"
```

#### 3.2.3 Checklist Fase 2

- [ ] Tambah field `angkatanPrefix` (opsional) di `certificate_batches` schema
- [ ] Update `generateBatch` untuk pakai `angkatanPrefix` jika tersedia
- [ ] Update UI GenerateBatchForm: tambah input "Prefix Angkatan (opsional)"
- [ ] Preview nomor di form harus reflect prefix yang diinput
- [ ] Backward compatible: batch existing tanpa prefix tetap pakai logic lama

---

### Fase 3 — View per Tahun (Prioritas Sedang)

**Tujuan:** Tampilan mirip tab-tab di spreadsheet (2011-2018, 2019-2022, 2023, 2024, 2025, 2026).

#### 3.3.1 UI Baru

Tambah tab/filter di halaman `/sertifikat/nomor`:
- Filter dropdown "Tahun" atau tab buttons per tahun
- Tabel: NO | ANGKATAN | NOMOR (range) | PESERTA | TANGGAL
- Summary di bawah: total batch, total sertifikat aktif tahun tersebut
- Quick link ke detail batch

#### 3.3.2 Server Action

```typescript
export async function listBatchesByYear(year: number): Promise<BatchRow[]> {
  // Filter by tahunKelulusan OR extract year dari createdAt
  // Order by angkatan ASC, createdAt ASC
}
```

#### 3.3.3 Checklist Fase 3

- [ ] Server action `listBatchesByYear`
- [ ] UI: tab/filter tahun di halaman batch list
- [ ] Tampilan ringkas mirip spreadsheet (NO, ANGKATAN, NOMOR range, PESERTA)
- [ ] Summary footer per tahun

---

### Fase 4 — Mapping Peserta ke Nomor Sertifikat (Prioritas Sedang)

**Tujuan:** Hubungkan nomor sertifikat individual ke nama peserta.

#### 3.4.1 Perubahan Schema

```typescript
// Tambah field di certificateItems
export const certificateItems = pgTable("certificate_items", {
  // ...existing fields
  pesertaKelasId: text("peserta_kelas_id")
    .references(() => pesertaKelas.id),    // Link ke peserta
  namaPeserta: varchar("nama_peserta", { length: 200 }), // Denormalized untuk display cepat
});
```

#### 3.4.2 Fitur

- Setelah generate batch, tampilkan tabel nomor + dropdown peserta untuk assign
- Auto-assign berdasarkan urutan peserta di kelas (jika mau)
- Export CSV dengan kolom tambahan: Nama Peserta, Email

#### 3.4.3 Checklist Fase 4

- [ ] Migration: tambah `peserta_kelas_id` dan `nama_peserta` di `certificate_items`
- [ ] UI: assign peserta ke nomor sertifikat (post-generate)
- [ ] Server action: `assignPesertaToCertificate(itemId, pesertaKelasId)`
- [ ] Server action: `bulkAssignPeserta(batchId, pesertaIds[])`
- [ ] Update export CSV untuk include nama peserta
- [ ] View detail batch: tampilkan nama peserta di samping nomor

---

### Fase 5 — Dashboard & Statistik Lanjutan (Prioritas Rendah)

#### 3.5.1 Widget Dashboard

Di halaman `/sertifikat/nomor`:
- Card: Total Sertifikat All-time, Tahun Ini, Bulan Ini
- Chart: Tren penerbitan per tahun (line chart)
- Breakdown per program (pie/bar chart)

#### 3.5.2 Checklist Fase 5

- [ ] Server action `getCertificateStats` (aggregated)
- [ ] Widget cards di atas batch list
- [ ] Chart tren per tahun (opsional, pakai recharts)
- [ ] Breakdown per program

---

## 4. Prioritas Implementasi

```
┌─────────────────────────────────────────────────────────────┐
│ FASE 1: Import Historis          │ ~2 hari │ ★★★ TINGGI    │
│ FASE 2: Format Angkatan Fleksibel│ ~1 hari │ ★★★ TINGGI    │
│ FASE 3: View per Tahun           │ ~1 hari │ ★★☆ SEDANG    │
│ FASE 4: Mapping Peserta          │ ~2 hari │ ★★☆ SEDANG    │
│ FASE 5: Dashboard Lanjutan       │ ~1 hari │ ★☆☆ RENDAH    │
└─────────────────────────────────────────────────────────────┘
Total estimasi: ~7 hari kerja
```

---

## 5. Catatan Teknis

### Serial Counter — Strategi Import

Setelah import data historis, serial counter harus di-set ke angka **tertinggi** yang ada di seluruh `certificate_items.serialNumber`. Ini memastikan generate batch baru tidak bentrok.

```sql
UPDATE certificate_serial_config 
SET value = (SELECT MAX(serial_number)::text FROM certificate_items)
WHERE key = 'last_serial_number';
```

### Backward Compatibility

- Batch yang sudah di-generate via Arka tetap valid
- Batch import tidak menaikkan counter (mode "catat saja")
- Format nomor lama dan baru bisa co-exist karena `fullNumber` di `certificate_items` adalah string bebas

### Integrasi dengan Kelas Pelatihan

- Batch import bisa tanpa `kelasId` (data lama mungkin tidak ada kelas di Arka)
- Batch baru tetap link ke `kelasPelatihan` untuk traceability
- `pesertaKelas` link opsional di Fase 4

---

## 6. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|--------|--------|----------|
| Duplikat serial saat import | Data korup | Validasi UNIQUE constraint + pre-check sebelum insert |
| Format angkatan terlalu bebas | Inkonsistensi | Dropdown program + validasi pattern di UI |
| Import data besar (2011-2026) timeout | UX buruk | Batch processing + progress indicator |
| Serial counter salah setelah import | Nomor bentrok | Auto-recalculate dari MAX(serial_number) |
| Legacy data tidak lengkap | Gap di rekap | Allow nullable fields, tampilkan "Data Tidak Lengkap" |

---

## 7. Referensi

- Spreadsheet sumber: Google Sheets "NO SERTIFIKAT" (tab per tahun)
- Modul existing: `/sertifikat/nomor/` (Certificate Hub)
- Schema: `certificate_batches`, `certificate_items`, `certificate_serial_config`
- Server actions: `src/server/actions/sertifikat/nomor/batches.ts`
- Blueprint merge awal: `docs/completed/MERGE_CERTIFICATE_HUB.md`
