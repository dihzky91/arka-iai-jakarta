import { z } from "zod";
import { JENIS_CUTI_VALUES } from "@/lib/cuti-utils";
import { validOperationalDate } from "@/lib/date-input-id";

const isoDate = z
  .string()
  .refine(validOperationalDate, "Tanggal harus lengkap dan valid");

export const createCutiSchema = z
  .object({
    jenisCuti: z.enum(JENIS_CUTI_VALUES).refine(
      (value) => value !== "lainnya" && value !== "sakit",
      { message: "Keperluan pribadi diajukan sebagai cuti tahunan; sakit dilaporkan melalui Absensi." },
    ),
    tanggalMulai: isoDate,
    tanggalSelesai: isoDate,
    alasan: z
      .string()
      .trim()
      .min(5, "Alasan cuti minimal 5 karakter")
      .max(1000, "Alasan cuti maksimal 1000 karakter"),
    approverStep1Id: z.string().min(1, "Approver tahap 1 wajib dipilih"),
    approverStep2Id: z.string().optional().nullable(),
    delegasiUserId: z.string().optional().nullable(),
    delegasiCatatan: z
      .string()
      .trim()
      .max(500, "Catatan delegasi maksimal 500 karakter")
      .optional()
      .nullable(),
    ccUserIds: z.array(z.string().min(1)).max(50).optional().default([]),
    lampiranUrl: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .nullable()
      .or(z.literal("")),
    lampiranNama: z.string().trim().max(255).optional().nullable(),
  })
  .refine((data) => data.tanggalSelesai >= data.tanggalMulai, {
    message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai",
    path: ["tanggalSelesai"],
  });

export type CreateCutiInput = z.infer<typeof createCutiSchema>;

export const processCutiApprovalSchema = z
  .object({
    id: z.string().min(1),
    action: z.enum(["disetujui", "ditolak"]),
    expectedStep: z.number().int().positive().optional(),
    catatan: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) => data.action === "disetujui" || (data.catatan && data.catatan.length >= 3),
    {
      message: "Alasan penolakan wajib diisi minimal 3 karakter",
      path: ["catatan"],
    },
  );

export type ProcessCutiApprovalInput = z.infer<typeof processCutiApprovalSchema>;

export const cancelCutiSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().max(500).optional(),
});

export type CancelCutiInput = z.infer<typeof cancelCutiSchema>;

