import { z } from "zod";
import {
  isValidHHmm,
  isValidIsoDate,
  validateShiftDefinition,
} from "@/lib/absensi-utils";

export const isoDateSchema = z
  .string()
  .trim()
  .refine((v) => isValidIsoDate(v), "Format tanggal harus YYYY-MM-DD yang valid.");

export const hhmmSchema = z
  .string()
  .trim()
  .refine((v) => isValidHHmm(v), "Format jam harus HH:mm (00:00–23:59).");

export const attendanceModeSchema = z.enum(["wfo", "wfh", "dinas_luar"]);
export const attendanceScheduleTypeSchema = z.enum(["fixed", "roster"]);

const codeSchema = z
  .string()
  .trim()
  .min(2, "Kode minimal 2 karakter.")
  .max(64, "Kode maksimal 64 karakter.")
  .regex(
    /^[A-Za-z0-9_-]+$/,
    "Kode hanya boleh berisi huruf, angka, garis bawah, atau tanda hubung.",
  );

// ─── SHIFTS ───────────────────────────────────────────────────────────────────

const shiftTimingObject = z.object({
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  endDayOffset: z.union([z.literal(0), z.literal(1)]).default(0),
  lateToleranceMinutes: z.number().int().min(0).max(120).default(0),
});

export const createAttendanceShiftSchema = shiftTimingObject
  .extend({
    code: codeSchema,
    name: z.string().trim().min(2, "Nama shift minimal 2 karakter.").max(150),
  })
  .superRefine((val, ctx) => {
    const check = validateShiftDefinition(val);
    if (!check.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error,
        path: ["endTime"],
      });
    }
  });

export const createAttendanceShiftVersionSchema = shiftTimingObject
  .extend({
    shiftId: z.string().trim().min(1),
  })
  .superRefine((val, ctx) => {
    const check = validateShiftDefinition(val);
    if (!check.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error,
        path: ["endTime"],
      });
    }
  });

export const archiveAttendanceShiftSchema = z.object({
  shiftId: z.string().trim().min(1),
});

// ─── LOCATIONS ────────────────────────────────────────────────────────────────

export const createAttendanceLocationSchema = z.object({
  namaLokasi: z
    .string()
    .trim()
    .min(2, "Nama lokasi minimal 2 karakter.")
    .max(150),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeter: z.number().int().min(20).max(5000).default(150),
});

export const updateAttendanceLocationSchema =
  createAttendanceLocationSchema.extend({
    id: z.number().int().positive(),
    isActive: z.boolean().optional(),
  });

export const archiveAttendanceLocationSchema = z.object({
  id: z.number().int().positive(),
});

// ─── GROUPS & VERSIONS ────────────────────────────────────────────────────────

export const createAttendanceGroupSchema = z.object({
  code: codeSchema,
  name: z.string().trim().min(2, "Nama grup minimal 2 karakter.").max(150),
});

export const fixedWeekdayItemSchema = z.object({
  isoWeekday: z.number().int().min(1).max(7),
  shiftVersionId: z.string().trim().min(1).nullable(),
});

export const saveAttendanceGroupVersionDraftSchema = z
  .object({
    versionId: z.string().trim().min(1).optional(),
    groupId: z.string().trim().min(1),
    effectiveFrom: isoDateSchema,
    scheduleType: attendanceScheduleTypeSchema,
    allowedModes: z
      .array(attendanceModeSchema)
      .min(1, "Pilih minimal satu mode kerja."),
    requireWfoGps: z.boolean(),
    respectNationalHoliday: z.boolean(),
    respectCollectiveLeave: z.boolean(),
    correctionApproverUserId: z.string().trim().min(1).nullable().optional(),
    locationIds: z.array(z.number().int().positive()).default([]),
    fixedWeekdays: z.array(fixedWeekdayItemSchema).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.allowedModes.includes("wfo") &&
      val.requireWfoGps &&
      val.locationIds.length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Pilih minimal satu lokasi aktif jika WFO wajib GPS.",
        path: ["locationIds"],
      });
    }
    if (val.scheduleType === "fixed") {
      const days = val.fixedWeekdays ?? [];
      const uniqueDays = new Set(days.map((d) => d.isoWeekday));
      if (days.length !== 7 || uniqueDays.size !== 7) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Jadwal fixed wajib mendefinisikan tepat 7 hari ISO (Senin 1 s.d. Minggu 7).",
          path: ["fixedWeekdays"],
        });
      }
    }
  });

export const publishAttendanceGroupVersionSchema = z.object({
  versionId: z.string().trim().min(1),
  reason: z.string().trim().min(3).max(500).optional(),
  previewToken: z.string().trim().min(1).optional(),
  confirmed: z.boolean().optional(),
});

// ─── MEMBERSHIPS ──────────────────────────────────────────────────────────────

export const assignAttendanceGroupMembershipSchema = z
  .object({
    userId: z.string().trim().min(1),
    groupId: z.string().trim().min(1),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.effectiveTo && val.effectiveTo <= val.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Tanggal akhir keanggotaan harus setelah tanggal mulai efektif.",
        path: ["effectiveTo"],
      });
    }
  });

export const endAttendanceGroupMembershipSchema = z.object({
  membershipId: z.string().trim().min(1),
  effectiveTo: isoDateSchema,
});

// ─── ROSTER ───────────────────────────────────────────────────────────────────

export const rosterDayInputSchema = z.object({
  userId: z.string().trim().min(1),
  workDate: isoDateSchema,
  shiftVersionId: z.string().trim().min(1).nullable(),
});

export const saveAttendanceRosterDraftSchema = z.object({
  groupId: z.string().trim().min(1),
  entries: z.array(rosterDayInputSchema).min(1).max(310),
});

export const publishAttendanceRosterSchema = z.object({
  groupId: z.string().trim().min(1),
  fromDate: isoDateSchema,
  toDate: isoDateSchema,
  userIds: z.array(z.string().trim().min(1)).optional(),
  dryRun: z.boolean().optional(),
});

// ─── GROUP HOLIDAYS ───────────────────────────────────────────────────────────

export const upsertAttendanceGroupHolidaySchema = z.object({
  groupId: z.string().trim().min(1),
  workDate: isoDateSchema,
  kind: z.enum(["off", "working_override"]),
  label: z.string().trim().min(2, "Keterangan minimal 2 karakter.").max(200),
});

export const deleteAttendanceGroupHolidaySchema = z.object({
  groupId: z.string().trim().min(1),
  workDate: isoDateSchema,
});

// ─── SCHEDULE OVERRIDE & SMART VALIDATION ─────────────────────────────────────

export const scheduleOverrideIntentSchema = z
  .object({
    mode: z.enum(["work", "off", "revert", "replacement"]),
    userIds: z
      .array(z.string().trim().min(1))
      .min(1, "Pilih minimal satu pegawai.")
      .max(200),
    workDate: isoDateSchema,
    shiftVersionId: z.string().trim().min(1).nullable().optional(),
    replacementWorkDate: isoDateSchema.nullable().optional(),
    replacementShiftVersionId: z.string().trim().min(1).nullable().optional(),
    reason: z
      .string()
      .trim()
      .min(3, "Alasan minimal 3 karakter.")
      .max(500, "Alasan maksimal 500 karakter."),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "work" && !val.shiftVersionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Override kerja wajib memilih shift.",
        path: ["shiftVersionId"],
      });
    }
    if (val.mode === "replacement") {
      if (!val.replacementWorkDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hari pengganti wajib menyertakan tanggal kerja pengganti.",
          path: ["replacementWorkDate"],
        });
      } else if (val.replacementWorkDate === val.workDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Tanggal kerja pengganti harus berbeda dari tanggal libur.",
          path: ["replacementWorkDate"],
        });
      }
      if (!val.replacementShiftVersionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hari pengganti wajib memilih shift.",
          path: ["replacementShiftVersionId"],
        });
      }
    }
    if (
      (val.mode === "off" || val.mode === "revert") &&
      (val.shiftVersionId || val.replacementShiftVersionId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Override off/revert tidak boleh menyertakan shift.",
        path: ["shiftVersionId"],
      });
    }
  });

export const previewAttendanceScheduleOverrideSchema = z.object({
  intent: scheduleOverrideIntentSchema,
});

export const commitAttendanceScheduleOverrideSchema = z.object({
  intent: scheduleOverrideIntentSchema,
  token: z.string().trim().min(1, "Token preview wajib ada."),
  confirmed: z.boolean().optional(),
});

// ─── EFFECTIVE ATTENDANCE REPORT ──────────────────────────────────────────────

export const listEffectiveAttendanceSchema = z
  .object({
    scope: z.enum(["mine", "all"]).default("mine"),
    userId: z.string().trim().min(1).optional(),
    from: isoDateSchema,
    to: isoDateSchema,
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(50),
    includeStats: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.to < val.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Tanggal akhir harus sama atau setelah tanggal mulai.",
        path: ["to"],
      });
    }
  });

export const effectiveAttendanceStatsSchema = z
  .object({
    scope: z.enum(["mine", "all"]).default("mine"),
    userId: z.string().trim().min(1).optional(),
    from: isoDateSchema,
    to: isoDateSchema,
  })
  .superRefine((val, ctx) => {
    if (val.to < val.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Tanggal akhir harus sama atau setelah tanggal mulai.",
        path: ["to"],
      });
    }
  });


// ─── GROUP-LEVEL SMART VALIDATION ─────────────────────────────────────────────

const groupChangeCommon = {
  reason: z
    .string()
    .trim()
    .min(3, "Alasan minimal 3 karakter.")
    .max(500),
  previewToken: z.string().trim().min(1).optional(),
  confirmed: z.boolean().optional(),
};

export const attendanceGroupChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("group_version_publish"),
    versionId: z.string().trim().min(1),
    ...groupChangeCommon,
  }),
  z.object({
    kind: z.literal("group_holiday"),
    groupId: z.string().trim().min(1),
    workDate: isoDateSchema,
    holidayKind: z.enum(["off", "working_override", "delete"]),
    label: z.string().trim().min(1).max(200).optional(),
    ...groupChangeCommon,
  }),
  z.object({
    kind: z.literal("membership_assign"),
    userId: z.string().trim().min(1),
    groupId: z.string().trim().min(1),
    effectiveFrom: isoDateSchema,
    effectiveTo: isoDateSchema.nullable().optional(),
    ...groupChangeCommon,
  }),
  z.object({
    kind: z.literal("membership_end"),
    userId: z.string().trim().min(1),
    membershipId: z.string().trim().min(1),
    effectiveTo: isoDateSchema,
    ...groupChangeCommon,
  }),
  z.object({
    kind: z.literal("roster_publish"),
    groupId: z.string().trim().min(1),
    fromDate: isoDateSchema,
    toDate: isoDateSchema,
    userIds: z.array(z.string().trim().min(1)).optional(),
    ...groupChangeCommon,
  }),
]);
