"use server";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { nanoid } from "nanoid";

import { db } from "@/server/db";
import {
  attendanceCorrectionEffective,
  attendanceCorrectionEvents,
  attendanceCorrectionRequests,
  attendanceGroupVersions,
  users,
} from "@/server/db/schema";
import { employeeExists } from "@/server/lib/employee-identity";
import { requireExplicitCapability, requireSession } from "@/server/actions/auth";
import { revalidateDashboardTag } from "@/server/lib/dashboard-revalidate";
import { DASHBOARD_TAGS } from "@/lib/dashboard-cache-tags";
import { writeAuditLog } from "@/server/lib/audit";
import {
  emitNotification,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { resolveEffectiveAttendance } from "@/server/lib/attendance-effective";
import {
  acquireAttendanceDayLock,
  ensureAttendanceDaySnapshot,
  resolveAttendanceSchedule,
} from "@/server/lib/attendance-schedule";
import { markAttendanceReminderScopeDirty } from "@/server/lib/attendance-reminders";
import { isFeatureEnabledForUser } from "@/server/lib/attendance-notification-rollout";
import {
  buildCorrectionNotificationKey,
  computeAttendanceCorrectionRequestHash,
  isWithinCorrectionWindow,
  toIsoOrNull,
  validateCorrectionAgainstSchedule,
} from "@/server/lib/attendance-correction";
import {
  userHasExplicitCapability,
  type CapabilityExecutor,
} from "@/server/lib/user-capabilities";
import { getTodayIsoInJakarta } from "@/lib/utils";
import {
  attendanceCorrectionDetailSchema,
  cancelAttendanceCorrectionSchema,
  decideAttendanceCorrectionSchema,
  listAttendanceCorrectionsSchema,
  reassignAttendanceCorrectionSchema,
  submitAttendanceCorrectionSchema,
} from "@/lib/validators/attendance-correction.schema";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

type CorrectionErrorCode =
  | "INVALID_INPUT"
  | "FUTURE_WORK_DATE"
  | "WINDOW_EXCEEDED"
  | "CLIENT_REQUEST_CONFLICT"
  | "PENDING_EXISTS"
  | "NOT_WORK_DAY"
  | "ROLLOUT_DISABLED"
  | "SELF_APPROVER_CONFIG"
  | "APPROVER_NOT_ELIGIBLE"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "ALREADY_DECIDED"
  | "SELF_APPROVAL"
  | "NOT_ASSIGNED"
  | "STALE_BASE"
  | "OUT_REQUIRES_IN"
  | "OUT_BEFORE_IN"
  | "IN_AFTER_EFFECTIVE_OUT"
  | "OUT_BEFORE_EFFECTIVE_IN"
  | "FUTURE_TIMESTAMP"
  | "IN_OUTSIDE_WINDOW"
  | "OUT_OUTSIDE_WINDOW";

function fail(code: CorrectionErrorCode, error: string, extra?: object) {
  return { ok: false as const, code, error, ...(extra ?? {}) };
}

function revalidateCorrectionPaths() {
  revalidatePath("/absensi");
  revalidatePath("/absensi/koreksi");
  revalidatePath("/dashboard");
  revalidateDashboardTag(DASHBOARD_TAGS.kepegawaian);
  revalidateNotificationPaths();
}

async function resolveApproverForSchedule(
  executor: CapabilityExecutor,
  schedule: ResolvedAttendanceSchedule,
  requesterId: string,
): Promise<string | null> {
  if (!schedule.groupVersionId) return null;

  const [version] = await executor
    .select({
      correctionApproverUserId:
        attendanceGroupVersions.correctionApproverUserId,
    })
    .from(attendanceGroupVersions)
    .where(eq(attendanceGroupVersions.id, schedule.groupVersionId))
    .limit(1);

  const approverId = version?.correctionApproverUserId ?? null;
  if (!approverId || approverId === requesterId) return null;

  return (await userHasExplicitCapability(approverId, "absensi:correction_approve", executor))
    ? approverId
    : null;
}

async function mapUserNames(
  executor: CapabilityExecutor,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const rows = await executor
    .select({ id: users.id, namaLengkap: users.namaLengkap })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((row) => [row.id, row.namaLengkap]));
}

// ─── SUBMIT ──────────────────────────────────────────────────────────────────

export async function submitAttendanceCorrection(input: unknown) {
  const session = await requireExplicitCapability("absensi:correction_request");
  const parsed = submitAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Data koreksi tidak valid.",
    );
  }

  const data = parsed.data;
  const now = new Date();
  const proposedInAt = data.proposedInAt ? new Date(data.proposedInAt) : null;
  const proposedOutAt = data.proposedOutAt ? new Date(data.proposedOutAt) : null;
  const requestHash = computeAttendanceCorrectionRequestHash({
    workDate: data.workDate,
    proposedInAt: data.proposedInAt,
    proposedOutAt: data.proposedOutAt,
    reason: data.reason,
  });

  const result = await db.transaction(async (tx) => {
    // Serialisasi idempotensi per (user, clientRequestId) agar retry dengan
    // work date berbeda tidak menabrak unique constraint secara mentah.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('arka-attendance-correction-client'), hashtext(${`${session.user.id}:${data.clientRequestId}`}))`,
    );

    // Idempotensi diperiksa lebih dulu, termasuk replay setelah jendela 30 hari.
    const [existing] = await tx
      .select()
      .from(attendanceCorrectionRequests)
      .where(
        and(
          eq(attendanceCorrectionRequests.userId, session.user.id),
          eq(attendanceCorrectionRequests.clientRequestId, data.clientRequestId),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.requestHash === requestHash) {
        return {
          ok: true as const,
          requestId: existing.id,
          duplicate: true,
          state: existing.state,
        };
      }
      return fail(
        "CLIENT_REQUEST_CONFLICT",
        "Permintaan dengan ID klien yang sama memiliki isi berbeda.",
      );
    }

    if (!await employeeExists(session.user.id, true, tx)) return fail("FORBIDDEN", "Hanya pegawai aktif dapat mengajukan koreksi.");
    if (!(await isFeatureEnabledForUser("attendance_correction", session.user.id, tx))) {
      return fail("ROLLOUT_DISABLED", "Pengajuan koreksi absensi belum tersedia untuk akun Anda.");
    }

    const todayIso = getTodayIsoInJakarta(now);
    if (data.workDate > todayIso) {
      return fail(
        "FUTURE_WORK_DATE",
        "Work date koreksi tidak boleh di masa depan.",
      );
    }
    if (!isWithinCorrectionWindow(data.workDate, todayIso)) {
      return fail(
        "WINDOW_EXCEEDED",
        "Koreksi hanya dapat diajukan dalam 30 hari kalender sejak work date.",
      );
    }

    await acquireAttendanceDayLock(tx, session.user.id, data.workDate);

    const [pending] = await tx
      .select({ id: attendanceCorrectionRequests.id })
      .from(attendanceCorrectionRequests)
      .where(
        and(
          eq(attendanceCorrectionRequests.userId, session.user.id),
          eq(attendanceCorrectionRequests.workDate, data.workDate),
          eq(attendanceCorrectionRequests.state, "diajukan"),
        ),
      )
      .limit(1);
    if (pending) {
      return fail(
        "PENDING_EXISTS",
        "Sudah ada pengajuan koreksi yang menunggu keputusan untuk work date ini.",
      );
    }

    // F3.2-REV-01: validasi memakai resolusi read-only (tanpa menulis snapshot).
    // Snapshot immutable baru dibuat setelah seluruh validasi & approver lolos,
    // sehingga penolakan meninggalkan nol perubahan.
    const previewSchedule = await resolveAttendanceSchedule(
      session.user.id,
      data.workDate,
      { now, executor: tx },
    );

    const effective = await resolveEffectiveAttendance(
      session.user.id,
      data.workDate,
      { executor: tx, now, schedule: previewSchedule },
    );

    const validation = validateCorrectionAgainstSchedule({
      schedule: previewSchedule,
      now,
      proposedInAt,
      proposedOutAt,
      effectiveCheckInAt: effective.checkIn.at,
      effectiveCheckOutAt: effective.checkOut.at,
    });
    if (!validation.ok) {
      return fail(validation.code, validation.error);
    }

    const approverId = await resolveApproverForSchedule(
      tx,
      previewSchedule,
      session.user.id,
    );
    // F3.2-REV-01: persist snapshot dari objek schedule yang SAMA dengan yang
    // dipakai untuk validasi dan penetapan approver (tanpa resolusi ulang).
    const { snapshotId } = await ensureAttendanceDaySnapshot(
      session.user.id,
      data.workDate,
      tx,
      now,
      { resolved: previewSchedule },
    );

    const requestId = `corr_${nanoid(20)}`;
    const eventId = `correv_${nanoid(20)}`;

    await tx.insert(attendanceCorrectionRequests).values({
      id: requestId,
      userId: session.user.id,
      workDate: data.workDate,
      snapshotId,
      assignedApproverId: approverId,
      state: "diajukan",
      clientRequestId: data.clientRequestId,
      requestHash,
      proposedInAt,
      proposedOutAt,
      baseValues: {
        checkInAt: toIsoOrNull(effective.checkIn.at),
        checkOutAt: toIsoOrNull(effective.checkOut.at),
        checkInSource: effective.checkIn.source,
        checkOutSource: effective.checkOut.source,
      },
      reason: data.reason.trim(),
      createdAt: now,
    });

    await tx.insert(attendanceCorrectionEvents).values({
      id: eventId,
      requestId,
      actorId: session.user.id,
      action: "submit",
      oldState: null,
      newState: "diajukan",
      beforeValues: null,
      afterValues: {
        proposedInAt: toIsoOrNull(proposedInAt),
        proposedOutAt: toIsoOrNull(proposedOutAt),
      },
      reason: null,
      createdAt: now,
    });

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_CORRECTION_SUBMITTED",
        entitasType: "attendance_correction",
        entitasId: requestId,
        detail: {
          workDate: data.workDate,
          approverId,
        },
      },
      tx,
    );

    if (approverId) await emitNotification(
      {
        userId: approverId,
        type: "absensi_correction_requested",
        title: "Pengajuan koreksi absensi",
        message:
          "Ada pengajuan koreksi absensi yang menunggu keputusan Anda.",
        entitasType: "attendance_correction",
        entitasId: requestId,
        eventKey: buildCorrectionNotificationKey(eventId, approverId),
      },
      tx,
    );

    return { ok: true as const, requestId, duplicate: false, state: "diajukan" };
  });

  if (result.ok) revalidateCorrectionPaths();
  return result;
}

// ─── LIST ────────────────────────────────────────────────────────────────────

export async function listAttendanceCorrections(input: unknown) {
  const parsed = listAttendanceCorrectionsSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Parameter daftar tidak valid.",
    );
  }
  const { scope, state, page, pageSize } = parsed.data;

  let sessionUserId: string;
  if (scope === "mine") {
    sessionUserId = (await requireExplicitCapability("absensi:correction_request"))
      .user.id;
  } else if (scope === "assigned") {
    sessionUserId = (await requireExplicitCapability("absensi:correction_approve"))
      .user.id;
  } else {
    sessionUserId = (await requireExplicitCapability("absensi:manage")).user.id;
  }

  // D-06: akses `absensi:manage` hanya untuk mengalihkan pengajuan terbuka.
  // Pengajuan terminal tidak boleh terbaca lewat scope manage.
  if (scope === "manage" && state && state !== "diajukan") {
    return { ok: true as const, page, pageSize, rows: [] };
  }

  const filters = [];
  if (scope === "mine") {
    filters.push(eq(attendanceCorrectionRequests.userId, sessionUserId));
  } else if (scope === "assigned") {
    filters.push(
      eq(attendanceCorrectionRequests.assignedApproverId, sessionUserId),
    );
  }
  if (scope === "manage") {
    filters.push(eq(attendanceCorrectionRequests.state, "diajukan"));
  } else if (state) {
    filters.push(eq(attendanceCorrectionRequests.state, state));
  }

  const rows = await db
    .select()
    .from(attendanceCorrectionRequests)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(
      desc(attendanceCorrectionRequests.createdAt),
      desc(attendanceCorrectionRequests.id),
    )
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const names = await mapUserNames(
    db,
    rows.flatMap((row) => [row.userId, row.assignedApproverId ?? ""]),
  );

  return {
    ok: true as const,
    page,
    pageSize,
    rows: rows.map((row) => {
      const base = {
        id: row.id,
        workDate: row.workDate,
        state: row.state,
        requesterName: names.get(row.userId) ?? "-",
        approverName: row.assignedApproverId
          ? (names.get(row.assignedApproverId) ?? "-")
          : null,
        createdAt: row.createdAt.toISOString(),
      };
      if (scope === "manage") return base;
      return {
        ...base,
        assignedApproverId: row.assignedApproverId,
        proposedInAt: row.proposedInAt?.toISOString() ?? null,
        proposedOutAt: row.proposedOutAt?.toISOString() ?? null,
        reason: row.reason,
        decidedAt: row.decidedAt?.toISOString() ?? null,
      };
    }),
  };
}

// ─── DETAIL ──────────────────────────────────────────────────────────────────

export async function getAttendanceCorrectionDetail(input: unknown) {
  const parsed = attendanceCorrectionDetailSchema.safeParse(input);
  if (!parsed.success) {
    return fail("INVALID_INPUT", "ID pengajuan tidak valid.");
  }
  const session = await requireSession();

  const [request] = await db
    .select()
    .from(attendanceCorrectionRequests)
    .where(eq(attendanceCorrectionRequests.id, parsed.data.requestId))
    .limit(1);
  if (!request) return fail("NOT_FOUND", "Pengajuan koreksi tidak ditemukan.");

  const isOwner = request.userId === session.user.id;
  const isApprover = request.assignedApproverId === session.user.id;
  const isManager = await userHasExplicitCapability(
    session.user.id,
    "absensi:manage",
  );

  if (!isOwner && !isApprover && !isManager) {
    return fail("FORBIDDEN", "Anda tidak memiliki akses ke pengajuan ini.");
  }

  if (
    isApprover &&
    !(await userHasExplicitCapability(
      session.user.id,
      "absensi:correction_approve",
    ))
  ) {
    return fail("FORBIDDEN", "Izin persetujuan koreksi Anda tidak aktif.");
  }

  // D-06: pengelola yang bukan pemohon/approver hanya boleh melihat pengajuan
  // terbuka (untuk reassign), bukan pengajuan terminal.
  const isManagerOnly = isManager && !isOwner && !isApprover;
  if (isManagerOnly && request.state !== "diajukan") {
    return fail(
      "FORBIDDEN",
      "Pengelola hanya dapat mengakses pengajuan terbuka untuk pengalihan.",
    );
  }

  const names = await mapUserNames(db, [
    request.userId,
    request.assignedApproverId ?? "",
  ]);

  const minimal = {
    id: request.id,
    workDate: request.workDate,
    state: request.state,
    requesterName: names.get(request.userId) ?? "-",
    approverName: request.assignedApproverId
      ? (names.get(request.assignedApproverId) ?? "-")
      : null,
    createdAt: request.createdAt.toISOString(),
  };

  // Pengelola tanpa peran pemohon/approver hanya menerima informasi minimum
  // yang diperlukan untuk reassign (D-06).
  if (!isOwner && !isApprover) {
    return { ok: true as const, scope: "manage" as const, request: minimal };
  }

  const events = await db
    .select()
    .from(attendanceCorrectionEvents)
    .where(eq(attendanceCorrectionEvents.requestId, request.id))
    .orderBy(attendanceCorrectionEvents.createdAt, attendanceCorrectionEvents.id);

  const reassignApproverIds: string[] = [];
  for (const event of events) {
    if (event.action !== "reassign") continue;
    const before = event.beforeValues as
      | { assignedApproverId?: unknown }
      | null;
    const after = event.afterValues as
      | { assignedApproverId?: unknown }
      | null;
    if (typeof before?.assignedApproverId === "string") {
      reassignApproverIds.push(before.assignedApproverId);
    }
    if (typeof after?.assignedApproverId === "string") {
      reassignApproverIds.push(after.assignedApproverId);
    }
  }
  const approverNameMap = await mapUserNames(db, reassignApproverIds);

  return {
    ok: true as const,
    scope: isOwner ? ("mine" as const) : ("assigned" as const),
    request: {
      ...minimal,
      assignedApproverId: request.assignedApproverId,
      proposedInAt: request.proposedInAt?.toISOString() ?? null,
      proposedOutAt: request.proposedOutAt?.toISOString() ?? null,
      baseValues: request.baseValues,
      reason: request.reason,
      decidedAt: request.decidedAt?.toISOString() ?? null,
      approverNames: Object.fromEntries(approverNameMap),
      events: events.map((event) => ({
        id: event.id,
        action: event.action,
        oldState: event.oldState,
        newState: event.newState,
        beforeValues: event.beforeValues,
        afterValues: event.afterValues,
        reason: event.reason,
        actorId: event.actorId,
        createdAt: event.createdAt.toISOString(),
      })),
    },
  };
}

// ─── DECIDE ──────────────────────────────────────────────────────────────────

export async function decideAttendanceCorrection(input: unknown) {
  const session = await requireExplicitCapability("absensi:correction_approve");
  const parsed = decideAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Keputusan tidak valid.",
    );
  }
  const { requestId, decision, reason } = parsed.data;
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(attendanceCorrectionRequests)
      .where(eq(attendanceCorrectionRequests.id, requestId))
      .for("update");

    if (!request) return fail("NOT_FOUND", "Pengajuan koreksi tidak ditemukan.");
    if (request.state !== "diajukan") {
      return fail(
        "ALREADY_DECIDED",
        "Pengajuan koreksi sudah diputuskan.",
        { state: request.state },
      );
    }
    if (request.userId === session.user.id) {
      return fail("SELF_APPROVAL", "Self-approval koreksi tidak diizinkan.");
    }
    if (request.assignedApproverId !== session.user.id) {
      return fail(
        "NOT_ASSIGNED",
        "Anda bukan approver yang ditetapkan untuk pengajuan ini.",
      );
    }

    const base = (request.baseValues ?? {}) as {
      checkInAt?: string | null;
      checkOutAt?: string | null;
    };

    if (decision === "approve") {
      await acquireAttendanceDayLock(tx, request.userId, request.workDate);
      const { schedule } = await ensureAttendanceDaySnapshot(
        request.userId,
        request.workDate,
        tx,
        now,
      );
      const effective = await resolveEffectiveAttendance(
        request.userId,
        request.workDate,
        { executor: tx, now, schedule },
      );

      const proposedInAt = request.proposedInAt ?? null;
      const proposedOutAt = request.proposedOutAt ?? null;

      if (
        proposedInAt &&
        (base.checkInAt ?? null) !== toIsoOrNull(effective.checkIn.at)
      ) {
        return fail(
          "STALE_BASE",
          "Data absensi berubah. Muat ulang dan tinjau pengajuan.",
        );
      }
      if (
        proposedOutAt &&
        (base.checkOutAt ?? null) !== toIsoOrNull(effective.checkOut.at)
      ) {
        return fail(
          "STALE_BASE",
          "Data absensi berubah. Muat ulang dan tinjau pengajuan.",
        );
      }

      const resolvedIn = proposedInAt ?? effective.checkIn.at;
      const resolvedOut = proposedOutAt ?? effective.checkOut.at;
      if (resolvedIn && resolvedOut && resolvedOut.getTime() < resolvedIn.getTime()) {
        return fail(
          "OUT_BEFORE_IN",
          "Waktu pulang efektif tidak boleh sebelum waktu masuk.",
        );
      }

      const eventId = `correv_${nanoid(20)}`;
      await tx.insert(attendanceCorrectionEvents).values({
        id: eventId,
        requestId,
        actorId: session.user.id,
        action: "approve",
        oldState: "diajukan",
        newState: "disetujui",
        beforeValues: base,
        afterValues: {
          checkInAt: toIsoOrNull(proposedInAt ?? effective.checkIn.at),
          checkOutAt: toIsoOrNull(proposedOutAt ?? effective.checkOut.at),
        },
        reason: null,
        createdAt: now,
      });

      const sides: Array<{
        side: "in" | "out";
        correctedAt: Date;
      }> = [];
      if (proposedInAt) sides.push({ side: "in", correctedAt: proposedInAt });
      if (proposedOutAt) sides.push({ side: "out", correctedAt: proposedOutAt });

      for (const item of sides) {
        await tx
          .insert(attendanceCorrectionEffective)
          .values({
            userId: request.userId,
            workDate: request.workDate,
            side: item.side,
            correctedAt: item.correctedAt,
            requestId,
            approvalEventId: eventId,
          })
          .onConflictDoUpdate({
            target: [
              attendanceCorrectionEffective.userId,
              attendanceCorrectionEffective.workDate,
              attendanceCorrectionEffective.side,
            ],
            set: {
              correctedAt: item.correctedAt,
              requestId,
              approvalEventId: eventId,
            },
          });
      }

      await tx
        .update(attendanceCorrectionRequests)
        .set({ state: "disetujui", decidedAt: now })
        .where(eq(attendanceCorrectionRequests.id, requestId));

      await writeAuditLog(
        {
          userId: session.user.id,
          aksi: "ATTENDANCE_CORRECTION_APPROVED",
          entitasType: "attendance_correction",
          entitasId: requestId,
          detail: { workDate: request.workDate, sides: sides.map((s) => s.side) },
        },
        tx,
      );

      await emitNotification(
        {
          userId: request.userId,
          type: "absensi_correction_status",
          title: "Koreksi absensi disetujui",
          message: "Pengajuan koreksi absensi Anda telah disetujui.",
          entitasType: "attendance_correction",
          entitasId: requestId,
          eventKey: buildCorrectionNotificationKey(eventId, request.userId),
        },
        tx,
      );

      // F4.1: overlay koreksi approved langsung memengaruhi eligibility reminder.
      await markAttendanceReminderScopeDirty(tx, {
        workDates: [request.workDate],
        userId: request.userId,
        reason: "correction_approved",
        now,
      });

      return { ok: true as const, state: "disetujui" };
    }

    const eventId = `correv_${nanoid(20)}`;
    await tx.insert(attendanceCorrectionEvents).values({
      id: eventId,
      requestId,
      actorId: session.user.id,
      action: "reject",
      oldState: "diajukan",
      newState: "ditolak",
      beforeValues: base,
      afterValues: null,
      reason: (reason ?? "").trim() || null,
      createdAt: now,
    });

    await tx
      .update(attendanceCorrectionRequests)
      .set({ state: "ditolak", decidedAt: now })
      .where(eq(attendanceCorrectionRequests.id, requestId));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_CORRECTION_REJECTED",
        entitasType: "attendance_correction",
        entitasId: requestId,
        detail: { workDate: request.workDate },
      },
      tx,
    );

    await emitNotification(
      {
        userId: request.userId,
        type: "absensi_correction_status",
        title: "Koreksi absensi ditolak",
        message: "Pengajuan koreksi absensi Anda ditolak.",
        entitasType: "attendance_correction",
        entitasId: requestId,
        eventKey: buildCorrectionNotificationKey(eventId, request.userId),
      },
      tx,
    );

    return { ok: true as const, state: "ditolak" };
  });

  if (result.ok) revalidateCorrectionPaths();
  return result;
}

// ─── CANCEL ──────────────────────────────────────────────────────────────────

export async function cancelAttendanceCorrection(input: unknown) {
  const session = await requireExplicitCapability("absensi:correction_request");
  const parsed = cancelAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID_INPUT", "ID pengajuan tidak valid.");
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(attendanceCorrectionRequests)
      .where(eq(attendanceCorrectionRequests.id, parsed.data.requestId))
      .for("update");

    if (!request) return fail("NOT_FOUND", "Pengajuan koreksi tidak ditemukan.");
    if (request.userId !== session.user.id) {
      return fail("FORBIDDEN", "Anda bukan pemilik pengajuan ini.");
    }
    if (request.state !== "diajukan") {
      return fail(
        "ALREADY_DECIDED",
        "Pengajuan koreksi sudah diputuskan.",
        { state: request.state },
      );
    }

    const eventId = `correv_${nanoid(20)}`;
    await tx.insert(attendanceCorrectionEvents).values({
      id: eventId,
      requestId: request.id,
      actorId: session.user.id,
      action: "cancel",
      oldState: "diajukan",
      newState: "dibatalkan",
      beforeValues: null,
      afterValues: null,
      reason: null,
      createdAt: now,
    });

    await tx
      .update(attendanceCorrectionRequests)
      .set({ state: "dibatalkan", decidedAt: now })
      .where(eq(attendanceCorrectionRequests.id, request.id));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_CORRECTION_CANCELLED",
        entitasType: "attendance_correction",
        entitasId: request.id,
        detail: { workDate: request.workDate },
      },
      tx,
    );

    if (request.assignedApproverId) {
      await emitNotification(
        {
          userId: request.assignedApproverId,
          type: "absensi_correction_status",
          title: "Pengajuan koreksi dibatalkan",
          message:
            "Pengajuan koreksi absensi dibatalkan oleh pemohon.",
          entitasType: "attendance_correction",
          entitasId: request.id,
          eventKey: buildCorrectionNotificationKey(
            eventId,
            request.assignedApproverId,
          ),
        },
        tx,
      );
    }

    return { ok: true as const, state: "dibatalkan" };
  });

  if (result.ok) revalidateCorrectionPaths();
  return result;
}

// ─── REASSIGN ────────────────────────────────────────────────────────────────

export async function reassignAttendanceCorrection(input: unknown) {
  const session = await requireExplicitCapability("absensi:manage");
  const parsed = reassignAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "INVALID_INPUT",
      parsed.error.issues[0]?.message ?? "Data pengalihan tidak valid.",
    );
  }
  const { requestId, approverUserId, reason } = parsed.data;
  const now = new Date();

  const result = await db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(attendanceCorrectionRequests)
      .where(eq(attendanceCorrectionRequests.id, requestId))
      .for("update");

    if (!request) return fail("NOT_FOUND", "Pengajuan koreksi tidak ditemukan.");
    if (request.state !== "diajukan") {
      return fail(
        "ALREADY_DECIDED",
        "Pengajuan koreksi sudah diputuskan.",
        { state: request.state },
      );
    }
    if (session.user.id === request.userId) {
      return fail("FORBIDDEN", "Pemohon tidak dapat mengalihkan pengajuannya sendiri.");
    }
    if (approverUserId === request.userId) {
      return fail(
        "SELF_APPROVER_CONFIG",
        "Approver tidak boleh sama dengan pemohon.",
      );
    }
    if (
      !(await userHasExplicitCapability(
        approverUserId,
        "absensi:correction_approve",
        tx,
      ))
    ) {
      return fail(
        "APPROVER_NOT_ELIGIBLE",
        "Approver tujuan harus akun aktif dengan izin absensi:correction_approve.",
      );
    }

    if (approverUserId === request.assignedApproverId) {
      return { ok: true as const, state: "diajukan", approverUserId };
    }

    const eventId = `correv_${nanoid(20)}`;
    await tx.insert(attendanceCorrectionEvents).values({
      id: eventId,
      requestId,
      actorId: session.user.id,
      action: "reassign",
      oldState: "diajukan",
      newState: "diajukan",
      beforeValues: { assignedApproverId: request.assignedApproverId },
      afterValues: { assignedApproverId: approverUserId },
      reason: reason.trim(),
      createdAt: now,
    });

    await tx
      .update(attendanceCorrectionRequests)
      .set({ assignedApproverId: approverUserId })
      .where(eq(attendanceCorrectionRequests.id, requestId));

    await writeAuditLog(
      {
        userId: session.user.id,
        aksi: "ATTENDANCE_CORRECTION_REASSIGNED",
        entitasType: "attendance_correction",
        entitasId: requestId,
        detail: {
          workDate: request.workDate,
          fromApproverId: request.assignedApproverId,
          toApproverId: approverUserId,
        },
      },
      tx,
    );

    await emitNotification(
      {
        userId: request.userId,
        type: "absensi_correction_status",
        title: "Pengajuan koreksi dialihkan",
        message:
          "Pengajuan koreksi absensi Anda dialihkan ke approver lain.",
        entitasType: "attendance_correction",
        entitasId: requestId,
        eventKey: buildCorrectionNotificationKey(eventId, request.userId),
      },
      tx,
    );

    await emitNotification(
      {
        userId: approverUserId,
        type: "absensi_correction_requested",
        title: "Pengajuan koreksi absensi",
        message:
          "Ada pengajuan koreksi absensi yang menunggu keputusan Anda.",
        entitasType: "attendance_correction",
        entitasId: requestId,
        eventKey: buildCorrectionNotificationKey(eventId, approverUserId),
      },
      tx,
    );

    if (request.assignedApproverId && request.assignedApproverId !== request.userId) {
      await emitNotification(
        {
          userId: request.assignedApproverId,
          type: "absensi_correction_status",
          title: "Pengajuan koreksi dialihkan",
          message: "Pengajuan koreksi ini telah dialihkan ke approver lain.",
          entitasType: "attendance_correction",
          entitasId: requestId,
          eventKey: buildCorrectionNotificationKey(eventId, request.assignedApproverId),
        },
        tx,
      );
    }

    return { ok: true as const, state: "diajukan", approverUserId };
  });

  if (result.ok) revalidateCorrectionPaths();
  return result;
}
