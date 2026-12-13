import { z } from "zod";

import { isoDateSchema } from "@/lib/validators/attendance-management.schema";

/**
 * F3.1 — Validator koreksi absensi (bentuk dan format input saja).
 *
 * Pemeriksaan yang bergantung pada waktu server, data efektif, snapshot,
 * penugasan approver pada request, jendela 30 hari, dan overlay jam efektif
 * berada pada F3.2 (server action), bukan di validator ini.
 */

const isoInstantSchema = z
  .string()
  .trim()
  .datetime({ offset: true, message: "Format waktu harus ISO 8601 dengan zona." });

const reasonSchema = z
  .string()
  .trim()
  .min(3, "Alasan minimal 3 karakter.")
  .max(500, "Alasan maksimal 500 karakter.");

const clientRequestIdSchema = z
  .string()
  .trim()
  .min(1, "ID pengajuan klien wajib diisi.")
  .max(128, "ID pengajuan klien maksimal 128 karakter.");

export const submitAttendanceCorrectionSchema = z
  .object({
    workDate: isoDateSchema,
    proposedInAt: isoInstantSchema.nullable().optional(),
    proposedOutAt: isoInstantSchema.nullable().optional(),
    reason: reasonSchema,
    clientRequestId: clientRequestIdSchema,
  })
  .superRefine((val, ctx) => {
    if (!val.proposedInAt && !val.proposedOutAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pilih minimal satu sisi (masuk atau pulang) untuk dikoreksi.",
        path: ["proposedInAt"],
      });
      return;
    }

    if (val.proposedInAt && val.proposedOutAt) {
      const inAt = Date.parse(val.proposedInAt);
      const outAt = Date.parse(val.proposedOutAt);
      if (Number.isFinite(inAt) && Number.isFinite(outAt) && outAt < inAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Waktu pulang tidak boleh sebelum waktu masuk.",
          path: ["proposedOutAt"],
        });
      }
    }
  });

export const decideAttendanceCorrectionSchema = z
  .object({
    requestId: z.string().trim().min(1),
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "reject") {
      const reason = val.reason?.trim() ?? "";
      if (reason.length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Alasan penolakan minimal 3 karakter.",
          path: ["reason"],
        });
      }
    }
  });

export const cancelAttendanceCorrectionSchema = z.object({
  requestId: z.string().trim().min(1),
});

export const reassignAttendanceCorrectionSchema = z.object({
  requestId: z.string().trim().min(1),
  approverUserId: z.string().trim().min(1),
  reason: reasonSchema,
});

export const listAttendanceCorrectionsSchema = z.object({
  scope: z.enum(["mine", "assigned", "manage"]).default("mine"),
  state: z
    .enum(["diajukan", "disetujui", "ditolak", "dibatalkan"])
    .optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
});

export const attendanceCorrectionDetailSchema = z.object({
  requestId: z.string().trim().min(1),
});

export type SubmitAttendanceCorrectionInput = z.infer<
  typeof submitAttendanceCorrectionSchema
>;
export type DecideAttendanceCorrectionInput = z.infer<
  typeof decideAttendanceCorrectionSchema
>;
export type ReassignAttendanceCorrectionInput = z.infer<
  typeof reassignAttendanceCorrectionSchema
>;
