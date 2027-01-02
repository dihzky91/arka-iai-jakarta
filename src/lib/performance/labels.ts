export const STATUS_LABEL = {
  draft: "Draf penilai",
  submitted: "Menunggu koreksi reviewer",
  reviewed: "Menunggu mengetahui",
  acknowledged: "Selesai",
} as const;

export const PERAN_LABEL = { penilai: "Penilai", reviewer: "Reviewer", mengetahui: "Mengetahui", pemantau: "Pemantau (baca saja)" } as const;
export const BAGIAN_LABEL = { tugas: "Penilaian Pelaksanaan Tugas", perilaku: "Penilaian Perilaku" } as const;

export const AKSI_LABEL: Record<string, string> = {
  created: "Penilaian dibuat",
  scores_saved: "Nilai disimpan",
  submitted: "Diajukan ke reviewer",
  returned: "Dikembalikan ke penilai",
  reviewed: "Disetujui reviewer",
  acknowledged: "Diketahui",
  reopened: "Dibuka kembali",
  template_applied: "Template terbaru diterapkan",
  exported: "Diekspor",
};

export const periodLabel = (period: { tahun: number; triwulan: number }) =>
  `Triwulan ${["I", "II", "III", "IV"][period.triwulan - 1]} ${period.tahun}`;

/** Nilai di bawah ini ditandai di rekap; bukan patokan resmi HRD. */
export const NILAI_RENDAH = 70;

export const angka = (value: string | number | null) =>
  value === null ? "-" : Number(value).toLocaleString("id-ID", { maximumFractionDigits: 2 });

export const persen = (bobotBp: number) => `${(bobotBp / 100).toLocaleString("id-ID")}%`;
