import "server-only";
import { isCoveredByLeaveSnapshot } from "@/lib/leave-workdays";

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, type DB, type DBTransaction } from "@/server/db";
import {
  absensiKaryawan,
  attendanceCorrectionEffective,
  pengajuanCuti,
  type AttendanceMode,
} from "@/server/db/schema";
import { calculateLateMinutesFromInstant, getShiftCheckoutGraceEnd } from "@/lib/absensi-utils";
import { addDaysToIsoDate } from "@/lib/utils";
import {
  resolveAttendanceSchedule,
  resolveAttendanceScheduleBatch,
  type ResolvedAttendanceSchedule,
} from "@/server/lib/attendance-schedule";

export type EffectiveAttendanceExecutor = DB | DBTransaction;

export type AttendanceEvidenceSource = "arka" | "manual" | "correction";

export interface CorrectionOverlaySide {
  at: Date;
  requestId: string;
  approvalEventId: string;
}

export interface CorrectionOverlay {
  in?: CorrectionOverlaySide | null;
  out?: CorrectionOverlaySide | null;
}

export type AttendanceConflictReason =
  | "CHECKOUT_BEFORE_CHECKIN"
  | "OUTSIDE_SHIFT_WINDOW"
  | "AMBIGUOUS_WORK_DATE";

export interface EffectiveAttendanceSide {
  at: Date | null;
  source: AttendanceEvidenceSource | null;
  evidenceId: string | null;
}

export interface RawAttendanceCandidateRow {
  id: string;
  userId: string | null;
  tanggal: string;
  jamMasuk: Date | null;
  jamPulang: Date | null;
  status: string;
  modeKerja: string;
  keterlambatanMenit: number | null;
  jarakMasukMeter: number | null;
  jarakPulangMeter: number | null;
  sumber: string;
  catatan: string | null;
  attendanceSnapshotId?: string | null;
  penugasanId?: string | null;
}

export interface EffectiveAttendanceDay {
  userId: string;
  workDate: string;
  schedule: ResolvedAttendanceSchedule;
  checkIn: EffectiveAttendanceSide;
  checkOut: EffectiveAttendanceSide;
  status: string | null;
  modeKerja: AttendanceMode;
  lateMinutes: number;
  jarakMasukMeter: number | null;
  jarakPulangMeter: number | null;
  catatan: string | null;
  conflictReason: AttendanceConflictReason | null;
  arkaRecordId: string | null;
  /** C2: referensi Penugasan pada baris ARKA (absensi di luar jadwal). */
  penugasanId: string | null;
  /**
   * C2/OD-04: ada kehadiran pada hari tanpa jadwal kerja (off, libur, jadwal
   * belum tersedia). Ditampilkan sebagai "Hadir di Luar Jadwal" tanpa
   * penilaian keterlambatan atau penambahan hari kerja reguler.
   */
  outsideSchedule: boolean;
}

function isOperationalLocalSource(
  sumber: string,
): sumber is AttendanceEvidenceSource {
  // D-04: Data DingTalk dikecualikan sepenuhnya dari resolver operasional.
  return sumber === "arka" || sumber === "manual";
}

// Pembacaan fakta yang sudah tersimpan tetap menerima grace checkout lama.
// Aksi clock-out dan pengajuan koreksi baru memakai window operasional.
function getRecordedCheckoutWindowEnd(endsAt: Date, clockOutWindowEnd: Date): number {
  return Math.max(clockOutWindowEnd.getTime(), getShiftCheckoutGraceEnd(endsAt).getTime());
}

function pickBestManualSide(params: {
  side: "in" | "out";
  workDate: string;
  schedule: ResolvedAttendanceSchedule;
  manualRows: readonly RawAttendanceCandidateRow[];
  adjacentSchedules?: {
    prev?: ResolvedAttendanceSchedule;
    next?: ResolvedAttendanceSchedule;
  };
}): {
  selected: RawAttendanceCandidateRow | null;
  ambiguous: boolean;
} {
  const { side, workDate, schedule, manualRows, adjacentSchedules } = params;
  const rowsWithTime = manualRows.filter((r) =>
    side === "in" ? r.jamMasuk !== null : r.jamPulang !== null,
  );
  if (rowsWithTime.length === 0) return { selected: null, ambiguous: false };

  // Untuk non-scheduled (legacy / off / holiday / unresolved_roster), hanya pakai tanggal sama
  if (
    schedule.state !== "scheduled" ||
    !schedule.startsAt ||
    !schedule.endsAt ||
    !schedule.clockInWindowStart ||
    !schedule.clockInWindowEnd ||
    !schedule.clockOutWindowEnd
  ) {
    const exact = rowsWithTime.find((r) => r.tanggal === workDate) ?? null;
    return { selected: exact, ambiguous: false };
  }

  const windowStart =
    side === "in" ? schedule.clockInWindowStart : schedule.startsAt;
  const windowEnd = side === "in" ? schedule.clockInWindowEnd.getTime()
    : getRecordedCheckoutWindowEnd(schedule.endsAt, schedule.clockOutWindowEnd);
  const targetAnchor = side === "in" ? schedule.startsAt : schedule.endsAt;

  // Kandidat: baris pada tanggal sama ATAU timestamp masuk dalam window shift ini
  const inWindowCandidates = rowsWithTime.filter((r) => {
    const ts = side === "in" ? r.jamMasuk! : r.jamPulang!;
    const inside =
      side === "in"
        ? ts.getTime() >= windowStart.getTime() &&
          ts.getTime() < windowEnd
        : ts.getTime() >= windowStart.getTime() &&
          ts.getTime() <= windowEnd;
    return inside;
  });

  const pool =
    inWindowCandidates.length > 0
      ? inWindowCandidates
      : rowsWithTime.filter((r) => r.tanggal === workDate);

  if (pool.length === 0) return { selected: null, ambiguous: false };

  // Urutkan: prefer tanggal === workDate, lalu jarak tersempit ke jadwal mulai/pulang
  const scored = pool.map((row) => {
    const ts = side === "in" ? row.jamMasuk! : row.jamPulang!;
    return {
      row,
      sameDate: row.tanggal === workDate ? 0 : 1,
      distanceMs: Math.abs(ts.getTime() - targetAnchor.getTime()),
    };
  });
  scored.sort(
    (a, b) => a.sameDate - b.sameDate || a.distanceMs - b.distanceMs,
  );

  const chosen = scored[0]!;
  let ambiguous = false;

  // Cek apakah timestamp manual terpilih sama kuatnya dengan shift hari tetangga
  if (adjacentSchedules && chosen.row.tanggal !== workDate) {
    const chosenTs = side === "in" ? chosen.row.jamMasuk! : chosen.row.jamPulang!;
    for (const neighbor of [adjacentSchedules.prev, adjacentSchedules.next]) {
      if (
        !neighbor ||
        neighbor.state !== "scheduled" ||
        !neighbor.startsAt ||
        !neighbor.endsAt ||
        !neighbor.clockInWindowStart ||
        !neighbor.clockInWindowEnd ||
        !neighbor.clockOutWindowEnd
      ) {
        continue;
      }
      const nStart =
        side === "in" ? neighbor.clockInWindowStart : neighbor.startsAt;
      const nEnd = side === "in" ? neighbor.clockInWindowEnd.getTime()
        : getRecordedCheckoutWindowEnd(neighbor.endsAt, neighbor.clockOutWindowEnd);
      const insideNeighbor =
        side === "in"
          ? chosenTs.getTime() >= nStart.getTime() &&
            chosenTs.getTime() < nEnd
          : chosenTs.getTime() >= nStart.getTime() &&
            chosenTs.getTime() <= nEnd;
      if (!insideNeighbor) continue;

      const nAnchor = side === "in" ? neighbor.startsAt : neighbor.endsAt;
      const neighborDist = Math.abs(chosenTs.getTime() - nAnchor.getTime());
      if (neighborDist === chosen.distanceMs) {
        ambiguous = true;
      }
    }
  }

  return { selected: chosen.row, ambiguous };
}

/**
 * Core pure resolver absensi efektif per sisi untuk `(userId, workDate)`:
 * - Mengecualikan sumber `dingtalk` (D-04).
 * - Prioritas per sisi: (overlay koreksi F3) -> `arka` -> `manual` lokal.
 * - Mendukung shift malam lintas tanggal & deteksi konflik urutan/window/ambiguitas.
 */
export function resolveEffectiveAttendanceForDay(params: {
  userId: string;
  workDate: string;
  schedule: ResolvedAttendanceSchedule;
  rawRows: readonly RawAttendanceCandidateRow[];
  hasApprovedCuti?: boolean;
  adjacentSchedules?: {
    prev?: ResolvedAttendanceSchedule;
    next?: ResolvedAttendanceSchedule;
  };
  correctionOverlay?: CorrectionOverlay;
}): EffectiveAttendanceDay {
  const {
    userId,
    workDate,
    schedule,
    rawRows,
    hasApprovedCuti = false,
    adjacentSchedules,
    correctionOverlay,
  } = params;

  const localRows = rawRows.filter(
    (r) => r.userId === userId && isOperationalLocalSource(r.sumber),
  );

  // Baris ARKA terikat langsung ke `workDate` (managed ARKA menulis tanggal = workDate)
  const arkaRow =
    localRows.find((r) => r.sumber === "arka" && r.tanggal === workDate) ?? null;

  const manualRows = localRows.filter((r) => r.sumber === "manual");
  const manualSameDate =
    manualRows.find((r) => r.tanggal === workDate) ?? null;

  const manualInChoice = pickBestManualSide({
    side: "in",
    workDate,
    schedule,
    manualRows,
    adjacentSchedules,
  });
  const manualOutChoice = pickBestManualSide({
    side: "out",
    workDate,
    schedule,
    manualRows,
    adjacentSchedules,
  });

  // Prioritas per sisi: overlay koreksi approved -> ARKA -> manual lokal
  const overlayIn = correctionOverlay?.in ?? null;
  const overlayOut = correctionOverlay?.out ?? null;

  const checkIn: EffectiveAttendanceSide = overlayIn
    ? {
        at: overlayIn.at,
        source: "correction",
        evidenceId: overlayIn.approvalEventId,
      }
    : arkaRow?.jamMasuk
      ? { at: arkaRow.jamMasuk, source: "arka", evidenceId: arkaRow.id }
      : manualInChoice.selected?.jamMasuk
        ? {
            at: manualInChoice.selected.jamMasuk,
            source: "manual",
            evidenceId: manualInChoice.selected.id,
          }
        : { at: null, source: null, evidenceId: null };

  const checkOut: EffectiveAttendanceSide = overlayOut
    ? {
        at: overlayOut.at,
        source: "correction",
        evidenceId: overlayOut.approvalEventId,
      }
    : arkaRow?.jamPulang
      ? { at: arkaRow.jamPulang, source: "arka", evidenceId: arkaRow.id }
      : manualOutChoice.selected?.jamPulang
        ? {
            at: manualOutChoice.selected.jamPulang,
            source: "manual",
            evidenceId: manualOutChoice.selected.id,
          }
        : { at: null, source: null, evidenceId: null };

  // Deteksi konflik data
  let conflictReason: AttendanceConflictReason | null = null;
  if (
    checkIn.at &&
    checkOut.at &&
    checkOut.at.getTime() < checkIn.at.getTime()
  ) {
    conflictReason = "CHECKOUT_BEFORE_CHECKIN";
  } else if (
    (checkIn.source === "manual" && manualInChoice.ambiguous) ||
    (checkOut.source === "manual" && manualOutChoice.ambiguous)
  ) {
    conflictReason = "AMBIGUOUS_WORK_DATE";
  } else if (
    schedule.state === "scheduled" &&
    schedule.startsAt &&
    schedule.endsAt &&
    schedule.clockInWindowStart &&
    schedule.clockInWindowEnd &&
    schedule.clockOutWindowEnd
  ) {
    if (
      checkIn.at &&
      (checkIn.at.getTime() < schedule.clockInWindowStart.getTime() ||
        checkIn.at.getTime() >= schedule.clockInWindowEnd.getTime())
    ) {
      conflictReason = "OUTSIDE_SHIFT_WINDOW";
    } else if (
      checkOut.at &&
      (checkOut.at.getTime() < schedule.startsAt.getTime() ||
        checkOut.at.getTime() > getRecordedCheckoutWindowEnd(schedule.endsAt, schedule.clockOutWindowEnd))
    ) {
      conflictReason = "OUTSIDE_SHIFT_WINDOW";
    }
  }

  const rawMode =
    (arkaRow?.modeKerja as AttendanceMode | undefined) ??
    (manualInChoice.selected?.modeKerja as AttendanceMode | undefined) ??
    (manualSameDate?.modeKerja as AttendanceMode | undefined) ??
    "wfo";
  const modeKerja: AttendanceMode =
    rawMode === "wfh" || rawMode === "dinas_luar" ? rawMode : "wfo";

  let lateMinutes = 0;
  let status: string | null = null;

  if (checkIn.at || checkOut.at) {
    if (checkIn.at && schedule.startsAt) {
      lateMinutes = calculateLateMinutesFromInstant(
        checkIn.at,
        schedule.startsAt,
        schedule.lateToleranceMinutes,
      );
    } else if (arkaRow?.jamMasuk) {
      lateMinutes = arkaRow.keterlambatanMenit ?? 0;
    } else if (manualInChoice.selected?.jamMasuk) {
      lateMinutes = manualInChoice.selected.keterlambatanMenit ?? 0;
    }

    status =
      modeKerja === "dinas_luar"
        ? "dinas_luar"
        : lateMinutes > 0
          ? "terlambat"
          : "hadir";
  } else {
    // Kedua sisi kosong: pertahankan status izin/sakit/cuti/alpha yang memang tercatat atau cuti approved.
    // Jangan menghitung alpha baru dari absennya data.
    const sameDayStatus =
      arkaRow?.status ?? manualSameDate?.status ?? null;
    if (
      sameDayStatus === "cuti" ||
      sameDayStatus === "sakit" ||
      sameDayStatus === "izin" ||
      sameDayStatus === "alpha"
    ) {
      status = sameDayStatus;
    } else if (hasApprovedCuti) {
      status = "cuti";
    } else {
      status = null;
    }
  }

  return {
    userId,
    workDate,
    schedule,
    checkIn,
    checkOut,
    status,
    modeKerja,
    lateMinutes,
    jarakMasukMeter: arkaRow?.jarakMasukMeter ?? manualInChoice.selected?.jarakMasukMeter ?? null,
    jarakPulangMeter: arkaRow?.jarakPulangMeter ?? manualOutChoice.selected?.jarakPulangMeter ?? null,
    catatan: arkaRow?.catatan ?? manualSameDate?.catatan ?? null,
    conflictReason,
    arkaRecordId: arkaRow?.id ?? null,
    penugasanId: arkaRow?.penugasanId ?? null,
    outsideSchedule:
      Boolean(checkIn.at || checkOut.at) &&
      (schedule.state === "off" ||
        schedule.state === "holiday" ||
        schedule.state === "unresolved_roster"),
  };
}

/**
 * Resolver absensi efektif tunggal untuk `(userId, workDate)` dari database/tx.
 */
export async function resolveEffectiveAttendance(
  userId: string,
  workDate: string,
  options?: {
    now?: Date;
    executor?: EffectiveAttendanceExecutor;
    schedule?: ResolvedAttendanceSchedule;
  },
): Promise<EffectiveAttendanceDay> {
  const executor = options?.executor ?? db;
  const now = options?.now ?? new Date();
  const prevDate = addDaysToIsoDate(workDate, -1);
  const nextDate = addDaysToIsoDate(workDate, 1);

  const [schedule, rawRows, cutiRows, overlayRows] = await Promise.all([
    options?.schedule
      ? Promise.resolve(options.schedule)
      : resolveAttendanceSchedule(userId, workDate, { now, executor }),
    executor
      .select({
        id: absensiKaryawan.id,
        userId: absensiKaryawan.userId,
        tanggal: absensiKaryawan.tanggal,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
        status: absensiKaryawan.status,
        modeKerja: absensiKaryawan.modeKerja,
        keterlambatanMenit: absensiKaryawan.keterlambatanMenit,
        jarakMasukMeter: absensiKaryawan.jarakMasukMeter,
        jarakPulangMeter: absensiKaryawan.jarakPulangMeter,
        sumber: absensiKaryawan.sumber,
        catatan: absensiKaryawan.catatan,
        attendanceSnapshotId: absensiKaryawan.attendanceSnapshotId,
        penugasanId: absensiKaryawan.penugasanId,
      })
      .from(absensiKaryawan)
      .where(
        and(
          eq(absensiKaryawan.userId, userId),
          inArray(absensiKaryawan.sumber, ["arka", "manual"]),
          gte(absensiKaryawan.tanggal, prevDate),
          lte(absensiKaryawan.tanggal, nextDate),
        ),
      ),
    executor
      .select({ id: pengajuanCuti.id, dates:pengajuanCuti.effectiveWorkDates })
      .from(pengajuanCuti)
      .where(
        and(
          eq(pengajuanCuti.userId, userId),
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, workDate),
          gte(pengajuanCuti.tanggalSelesai, workDate),
        ),
      )
      .limit(1),
    executor
      .select({
        side: attendanceCorrectionEffective.side,
        correctedAt: attendanceCorrectionEffective.correctedAt,
        requestId: attendanceCorrectionEffective.requestId,
        approvalEventId: attendanceCorrectionEffective.approvalEventId,
      })
      .from(attendanceCorrectionEffective)
      .where(
        and(
          eq(attendanceCorrectionEffective.userId, userId),
          eq(attendanceCorrectionEffective.workDate, workDate),
        ),
      ),
  ]);

  const correctionOverlay: CorrectionOverlay = {};
  for (const row of overlayRows) {
    correctionOverlay[row.side] = {
      at: row.correctedAt,
      requestId: row.requestId,
      approvalEventId: row.approvalEventId,
    };
  }

  return resolveEffectiveAttendanceForDay({
    userId,
    workDate,
    schedule,
    rawRows,
    hasApprovedCuti: cutiRows.some(c=>c.dates ? c.dates.includes(workDate) : true),
    correctionOverlay,
  });
}

function expandIsoDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to && dates.length <= 40) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

/**
 * Resolver batch set-based untuk rekap efektif (`userIds x [from..to]`).
 * Tidak ada N+1 query.
 */
export async function resolveEffectiveAttendanceBatch(params: {
  userIds: readonly string[];
  from: string;
  to: string;
  now?: Date;
  executor?: EffectiveAttendanceExecutor;
}): Promise<EffectiveAttendanceDay[]> {
  const executor = params.executor ?? db;
  const now = params.now ?? new Date();
  const uniqueUsers = Array.from(new Set(params.userIds.filter(Boolean)));
  const targetDates = expandIsoDates(params.from, params.to);
  if (uniqueUsers.length === 0 || targetDates.length === 0) return [];

  const paddedFrom = addDaysToIsoDate(params.from, -1);
  const paddedTo = addDaysToIsoDate(params.to, 1);
  const paddedDates = expandIsoDates(paddedFrom, paddedTo);

  const [scheduleMap, rawRows, approvedCutiRows, overlayRows] = await Promise.all([
    resolveAttendanceScheduleBatch({
      userIds: uniqueUsers,
      dates: paddedDates,
      now,
      executor,
    }),
    executor
      .select({
        id: absensiKaryawan.id,
        userId: absensiKaryawan.userId,
        tanggal: absensiKaryawan.tanggal,
        jamMasuk: absensiKaryawan.jamMasuk,
        jamPulang: absensiKaryawan.jamPulang,
        status: absensiKaryawan.status,
        modeKerja: absensiKaryawan.modeKerja,
        keterlambatanMenit: absensiKaryawan.keterlambatanMenit,
        jarakMasukMeter: absensiKaryawan.jarakMasukMeter,
        jarakPulangMeter: absensiKaryawan.jarakPulangMeter,
        sumber: absensiKaryawan.sumber,
        catatan: absensiKaryawan.catatan,
        attendanceSnapshotId: absensiKaryawan.attendanceSnapshotId,
        penugasanId: absensiKaryawan.penugasanId,
      })
      .from(absensiKaryawan)
      .where(
        and(
          inArray(absensiKaryawan.userId, uniqueUsers),
          inArray(absensiKaryawan.sumber, ["arka", "manual"]),
          gte(absensiKaryawan.tanggal, paddedFrom),
          lte(absensiKaryawan.tanggal, paddedTo),
        ),
      ),
    executor
      .select({
        userId: pengajuanCuti.userId,
        tanggalMulai: pengajuanCuti.tanggalMulai,
        tanggalSelesai: pengajuanCuti.tanggalSelesai,
        dates:pengajuanCuti.effectiveWorkDates,
      })
      .from(pengajuanCuti)
      .where(
        and(
          inArray(pengajuanCuti.userId, uniqueUsers),
          eq(pengajuanCuti.status, "disetujui"),
          lte(pengajuanCuti.tanggalMulai, params.to),
          gte(pengajuanCuti.tanggalSelesai, params.from),
        ),
      ),
    executor
      .select({
        userId: attendanceCorrectionEffective.userId,
        workDate: attendanceCorrectionEffective.workDate,
        side: attendanceCorrectionEffective.side,
        correctedAt: attendanceCorrectionEffective.correctedAt,
        requestId: attendanceCorrectionEffective.requestId,
        approvalEventId: attendanceCorrectionEffective.approvalEventId,
      })
      .from(attendanceCorrectionEffective)
      .where(
        and(
          inArray(attendanceCorrectionEffective.userId, uniqueUsers),
          gte(attendanceCorrectionEffective.workDate, paddedFrom),
          lte(attendanceCorrectionEffective.workDate, paddedTo),
        ),
      ),
  ]);

  const rowsByUser = new Map<string, RawAttendanceCandidateRow[]>();
  for (const row of rawRows) {
    if (!row.userId) continue;
    const list = rowsByUser.get(row.userId) ?? [];
    list.push(row);
    rowsByUser.set(row.userId, list);
  }

  const cutiByUser = new Map<
    string,
    Array<{ start: string; end: string; dates?:string[] | null }>
  >();
  for (const c of approvedCutiRows) {
    const list = cutiByUser.get(c.userId) ?? [];
    list.push({ start: c.tanggalMulai, end: c.tanggalSelesai, dates:c.dates });
    cutiByUser.set(c.userId, list);
  }

  const overlayByUserDate = new Map<string, CorrectionOverlay>();
  for (const row of overlayRows) {
    const key = `${row.userId}:${row.workDate}`;
    const overlay = overlayByUserDate.get(key) ?? {};
    overlay[row.side] = {
      at: row.correctedAt,
      requestId: row.requestId,
      approvalEventId: row.approvalEventId,
    };
    overlayByUserDate.set(key, overlay);
  }

  const results: EffectiveAttendanceDay[] = [];
  // Urutkan terbaru dulu (`workDate DESC`, lalu `userId`) agar stabil untuk pagination
  const descDates = [...targetDates].reverse();
  for (const workDate of descDates) {
    const prevDate = addDaysToIsoDate(workDate, -1);
    const nextDate = addDaysToIsoDate(workDate, 1);

    for (const userId of uniqueUsers) {
      const schedule = scheduleMap.get(`${userId}:${workDate}`);
      if (!schedule) continue;

      const userCuti = cutiByUser.get(userId) ?? [];
      const hasApprovedCuti = userCuti.some(
        (c) => isCoveredByLeaveSnapshot(workDate,c),
      );

      results.push(
        resolveEffectiveAttendanceForDay({
          userId,
          workDate,
          schedule,
          rawRows: rowsByUser.get(userId) ?? [],
          hasApprovedCuti,
          adjacentSchedules: {
            prev: scheduleMap.get(`${userId}:${prevDate}`),
            next: scheduleMap.get(`${userId}:${nextDate}`),
          },
          correctionOverlay: overlayByUserDate.get(`${userId}:${workDate}`),
        }),
      );
    }
  }

  return results;
}

