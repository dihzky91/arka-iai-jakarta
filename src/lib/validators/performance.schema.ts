import { z } from "zod";

const id = z.string().min(1).max(100);
const serialId = z.number().int().positive();
const revision = z.number().int().min(0);
const reason = z.string().trim().min(5, "Alasan wajib diisi (minimal 5 karakter).").max(2000);

export const periodCreateSchema = z.object({
  tahun: z.number().int().min(2026).max(2100),
  triwulan: z.number().int().min(1).max(4),
});

export const periodCloseSchema = z.object({ periodId: serialId });

export const templateSaveSchema = z.object({
  subjectUserId: id,
  items: z
    .array(
      z.object({
        bagian: z.enum(["tugas", "perilaku"]),
        uraian: z.string().trim().min(1, "Uraian wajib diisi.").max(2000),
        bobotBp: z.number().int().min(1).max(10_000),
      }),
    )
    .min(1)
    .max(100),
});

export const templateActivateSchema = z.object({ templateId: serialId });

export const assessmentCreateSchema = z.object({ periodId: serialId, subjectUserId: id });

export const assessmentScoresSchema = z.object({
  assessmentId: id,
  revision,
  scores: z
    .array(
      z.object({
        itemId: serialId,
        nilai: z.number().int().min(0).max(100).nullable(),
        catatan: z.string().max(2000).nullable().optional(),
      }),
    )
    .max(100),
  catatan: z.string().max(4000).nullable().optional(),
});

export const assessmentStepSchema = z.object({ assessmentId: id, revision });
export const assessmentStepsSchema = z.object({ steps: z.array(assessmentStepSchema).min(1).max(100) });
export const assessmentReasonSchema = z.object({ assessmentId: id, revision, alasan: reason });

export const accessAssignSchema = z.object({
  peran: z.enum(["penilai", "reviewer", "mengetahui", "pemantau"]),
  userId: id,
  alasan: reason,
});
export const accessRevokeSchema = z.object({ userId: id, alasan: reason });

export type AccessAssignInput = z.infer<typeof accessAssignSchema>;
export type AccessRevokeInput = z.infer<typeof accessRevokeSchema>;
export type PeriodCreateInput = z.infer<typeof periodCreateSchema>;
export type TemplateSaveInput = z.infer<typeof templateSaveSchema>;
export type AssessmentScoresInput = z.infer<typeof assessmentScoresSchema>;
export type AssessmentStepInput = z.infer<typeof assessmentStepSchema>;
export type AssessmentReasonInput = z.infer<typeof assessmentReasonSchema>;
