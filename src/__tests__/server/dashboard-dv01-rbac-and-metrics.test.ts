import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireSessionMock,
  requireCapabilityMock,
  getCurrentUserAccessMock,
  getAttendanceAccessMock,
  countUnreadAnnouncementsMock,
  computeScopedKepegawaianMetricsMock,
  getScopedPendingCutiListMock,
  dbSelectMock,
  cacheEntries,
} = vi.hoisted(() => ({
  requireSessionMock: vi.fn(),
  requireCapabilityMock: vi.fn(),
  getCurrentUserAccessMock: vi.fn(),
  getAttendanceAccessMock: vi.fn(),
  countUnreadAnnouncementsMock: vi.fn(),
  computeScopedKepegawaianMetricsMock: vi.fn(),
  getScopedPendingCutiListMock: vi.fn(),
  dbSelectMock: vi.fn(),
  cacheEntries: new Map<string, unknown>(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T, key: string[]) =>
    (...args: Parameters<T>) => {
      const cacheKey = JSON.stringify([key, args]);
      if (!cacheEntries.has(cacheKey)) cacheEntries.set(cacheKey, fn(...args));
      return cacheEntries.get(cacheKey);
    },
  updateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/server/actions/auth", () => ({
  requireSession: requireSessionMock,
  requireCapability: requireCapabilityMock,
  requireAnyCapability: vi.fn(),
  getCurrentUserAccess: getCurrentUserAccessMock,
  getAttendanceAccess: getAttendanceAccessMock,
}));

vi.mock("@/server/actions/announcements", () => ({
  countUnreadAnnouncements: countUnreadAnnouncementsMock,
}));

vi.mock("@/server/db", () => ({
  db: {
    select: dbSelectMock,
  },
}));

vi.mock("@/server/lib/dashboard-kepegawaian", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/lib/dashboard-kepegawaian")>();
  return {
    ...actual,
    computeScopedKepegawaianMetrics: computeScopedKepegawaianMetricsMock,
    getScopedPendingCutiList: getScopedPendingCutiListMock,
  };
});

import {
  buildKepegawaianScopeSignature,
  hasAnyKepegawaianDashboardScope,
  resolveIndependentKepegawaianScopes,
  summarizeEffectiveAttendanceDays,
} from "@/server/lib/dashboard-kepegawaian";
import {
  DASHBOARD_WIDGETS,
  resolveVisibleWidgets,
} from "@/lib/dashboard-widgets";
import {
  getProjectCentricData,
  getRoleDashboardData,
} from "@/server/actions/statistics";
import type { EffectiveAttendanceDay } from "@/server/lib/attendance-effective";
import type { ResolvedAttendanceSchedule } from "@/server/lib/attendance-schedule";

function makeChainResult(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  const resolve = () => Promise.resolve(rows);
  chain.from = () => chain;
  chain.innerJoin = () => chain;
  chain.leftJoin = () => chain;
  chain.where = () => chain;
  chain.groupBy = () => chain;
  chain.orderBy = () => chain;
  chain.limit = () => Promise.resolve(rows);
  chain.then = (
    onFulfilled?: (v: unknown[]) => unknown,
    onRejected?: (e: unknown) => unknown,
  ) => resolve().then(onFulfilled, onRejected);
  return chain;
}

function makeSchedule(
  state: ResolvedAttendanceSchedule["state"] = "scheduled",
): ResolvedAttendanceSchedule {
  return {
    workDate: "2026-12-18",
    state,
    fromSnapshot: false,
    snapshotId: null,
    groupMembershipId: state === "legacy" ? null : "mem-1",
    groupId: state === "legacy" ? null : "grp-1",
    groupCode: state === "legacy" ? null : "REG",
    groupName: state === "legacy" ? null : "Reguler",
    groupVersionId: state === "legacy" ? null : "gv-1",
    scheduleType: state === "legacy" ? null : "fixed",
    shiftVersionId: state === "legacy" ? null : "sv-1",
    shiftCode: state === "legacy" ? null : "WKD",
    shiftName: state === "legacy" ? null : "Weekday",
    startTime: "09:00",
    endTime: "17:00",
    endDayOffset: 0,
    lateToleranceMinutes: 0,
    startsAt: new Date("2026-12-18T02:00:00.000Z"),
    endsAt: new Date("2026-12-18T10:00:00.000Z"),
    clockInWindowStart: new Date("2026-12-17T22:00:00.000Z"),
    clockInWindowEnd: new Date("2026-12-18T10:00:00.000Z"),
    clockOutWindowEnd: new Date("2026-12-18T18:00:00.000Z"),
    freezeAt: null,
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    respectNationalHoliday: true,
    respectCollectiveLeave: true,
    locations: [],
    holidayLabel: null,
    holidaySource: null,
    scheduleSource: state === "legacy" ? "legacy" : "fixed",
    obligation: state === "scheduled" ? "required" : "unknown",
    leave: "none",
    requiredIntervals: [],
  };
}

function makeEffectiveDay(
  userId: string,
  status: string | null,
  opts?: {
    workDate?: string;
    scheduleState?: ResolvedAttendanceSchedule["state"];
    hasCheckIn?: boolean;
    conflictReason?: EffectiveAttendanceDay["conflictReason"];
  },
): EffectiveAttendanceDay {
  const workDate = opts?.workDate ?? "2026-12-18";
  const hasCheckIn =
    opts?.hasCheckIn ??
    (status === "hadir" || status === "terlambat" || status === "dinas_luar");
  return {
    userId,
    workDate,
    schedule: makeSchedule(opts?.scheduleState ?? "scheduled"),
    checkIn: {
      at: hasCheckIn ? new Date("2026-12-18T02:05:00.000Z") : null,
      source: hasCheckIn ? "arka" : null,
      evidenceId: hasCheckIn ? `ev-${userId}` : null,
    },
    checkOut: { at: null, source: null, evidenceId: null },
    status,
    modeKerja: status === "dinas_luar" ? "dinas_luar" : "wfo",
    lateMinutes: status === "terlambat" ? 15 : 0,
    jarakMasukMeter: 20,
    jarakPulangMeter: null,
    catatan: null,
    conflictReason: opts?.conflictReason ?? null,
    arkaRecordId: hasCheckIn ? `rec-${userId}` : null,
    penugasanId: null,
    outsideSchedule: false,
  };
}

describe("DV-01 / PO-01 — Effective Attendance Summary & Independent RBAC Scopes", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-12-18T03:00:00Z"));
    vi.clearAllMocks();
    cacheEntries.clear();
    dbSelectMock.mockImplementation(() => makeChainResult([]));
  });

  afterEach(() => vi.useRealTimers());

  it("counts Hadir Hari Ini as hadir + terlambat + dinas_luar without double counting", () => {
    const days: EffectiveAttendanceDay[] = [
      makeEffectiveDay("u-1", "hadir"),
      makeEffectiveDay("u-2", "terlambat"),
      makeEffectiveDay("u-3", "dinas_luar"),
      // Duplicate entry for same (userId, workDate) must never be double-counted
      makeEffectiveDay("u-3", "dinas_luar"),
      makeEffectiveDay("u-4", "cuti", { hasCheckIn: false }),
      makeEffectiveDay("u-5", "alpha", { hasCheckIn: false }),
      makeEffectiveDay("u-6", "sakit", { hasCheckIn: false }),
      makeEffectiveDay("u-7", null, {
        scheduleState: "legacy",
        hasCheckIn: false,
      }),
    ];

    const summary = summarizeEffectiveAttendanceDays(days, "all");

    expect(summary.hadirTepatWaktuHariIni).toBe(1);
    expect(summary.terlambatHariIni).toBe(1);
    expect(summary.dinasLuarHariIni).toBe(1);
    expect(summary.hadirHariIni).toBe(3);
    expect(summary.cutiHariIni).toBe(1);
    expect(summary.alphaHariIni).toBe(1);
    expect(summary.izinSakitHariIni).toBe(1);
  });

  it("enforces PO-01: saldo_cuti:view_all does NOT grant global leave request / approval access", () => {
    const scopes = resolveIndependentKepegawaianScopes({
      capabilities: ["absensi:view", "cuti:view", "saldo_cuti:view_all"],
      isSuperAdmin: false,
      attendanceAccess: {
        isActive: true,
        canViewAbsensi: true,
        canViewAllAttendanceReport: false,
      },
    });

    expect(scopes.attendanceScope).toBe("mine");
    expect(scopes.saldoCutiScope).toBe("all");
    expect(scopes.hasGlobalCutiApprove).toBe(false);
    expect(scopes.canViewOwnCuti).toBe(true);
  });

  it("keeps attendanceScope='mine' even when pejabat has cuti:approve without absensi:report_all", () => {
    const scopes = resolveIndependentKepegawaianScopes({
      capabilities: ["absensi:view", "cuti:view", "cuti:approve"],
      isSuperAdmin: false,
      attendanceAccess: {
        isActive: true,
        canViewAbsensi: true,
        canViewAllAttendanceReport: false,
      },
    });

    expect(scopes.attendanceScope).toBe("mine");
    expect(scopes.hasGlobalCutiApprove).toBe(true);
    expect(hasAnyKepegawaianDashboardScope(scopes)).toBe(true);
  });

  it("disables attendanceScope when user account is inactive while producing distinct cache signatures per scope", () => {
    const inactiveAtt = resolveIndependentKepegawaianScopes({
      capabilities: ["absensi:report_all"],
      isSuperAdmin: false,
      attendanceAccess: {
        isActive: false,
        canViewAbsensi: true,
        canViewAllAttendanceReport: true,
      },
    });
    expect(inactiveAtt.attendanceScope).toBeNull();
    expect(hasAnyKepegawaianDashboardScope(inactiveAtt)).toBe(false);

    const activeAtt = resolveIndependentKepegawaianScopes({
      capabilities: ["absensi:report_all"],
      isSuperAdmin: false,
      attendanceAccess: {
        isActive: true,
        canViewAbsensi: true,
        canViewAllAttendanceReport: true,
      },
    });
    expect(activeAtt.attendanceScope).toBe("all");
    expect(buildKepegawaianScopeSignature(activeAtt)).not.toBe(
      buildKepegawaianScopeSignature(inactiveAtt),
    );
  });

  it("gates every data-bearing widget in DASHBOARD_WIDGETS by capability (including clock_in_out and quick_stats)", () => {
    const zeroCapProjectWidgets = resolveVisibleWidgets(
      null,
      [],
      false,
      true,
    ).map((w) => w.key);
    expect(zeroCapProjectWidgets).toEqual(["quick_actions", "needs_attention"]);

    const zeroCapAdminWidgets = resolveVisibleWidgets(
      null,
      [],
      false,
      false,
    ).map((w) => w.key);
    expect(zeroCapAdminWidgets).toEqual(["quick_actions", "needs_attention"]);

    for (const def of DASHBOARD_WIDGETS) {
      // needs_attention tanpa data sendiri: itemnya sudah disaring server.
      if (def.key !== "quick_actions" && def.key !== "needs_attention") {
        expect(def.requiredCapability).toBeDefined();
      }
    }
  });

  it("populates unreadAnnouncements from countUnreadAnnouncements in getProjectCentricData and zeroes it without announcement:view", async () => {
    requireCapabilityMock.mockResolvedValue({ user: { id: "user-1" } });
    getCurrentUserAccessMock.mockResolvedValue({
      role: "staff",
      roleId: null,
      isSuperAdmin: false,
      capabilities: ["projects:view", "announcement:view"],
    });
    countUnreadAnnouncementsMock.mockResolvedValue(4);

    const withPerm = await getProjectCentricData();
    expect(withPerm.unreadAnnouncements).toBe(4);
    expect(countUnreadAnnouncementsMock).toHaveBeenCalledTimes(1);

    countUnreadAnnouncementsMock.mockClear();
    getCurrentUserAccessMock.mockResolvedValue({
      role: "staff",
      roleId: null,
      isSuperAdmin: false,
      capabilities: ["projects:view"],
    });

    const withoutPerm = await getProjectCentricData();
    expect(withoutPerm.unreadAnnouncements).toBe(0);
    expect(countUnreadAnnouncementsMock).not.toHaveBeenCalled();
  });

  it("DV-04: gates agenda payload and query by calendar:view even after revoke, isolates users and consolidates task counts", async () => {
    const caps = (calendar: boolean) => ({ role: "staff", roleId: null, isSuperAdmin: false,
      capabilities: calendar ? ["projects:view", "calendar:view"] : ["projects:view"] });
    requireCapabilityMock.mockResolvedValue({ user: { id: "user-1" } });
    getCurrentUserAccessMock.mockResolvedValue(caps(true));
    dbSelectMock.mockImplementation((fields: Record<string, unknown>) => {
      if ("overdue" in fields) return makeChainResult([
        { status: "todo", count: 3, overdue: 2 },
        { status: "in_progress", count: 1, overdue: 0 },
        { status: "done", count: 5, overdue: 0 },
      ]);
      if ("eventType" in fields) return makeChainResult([{ id: "private-1", title: "Allowed agenda", startDate: new Date("2026-12-18T03:00:00Z"), eventType: "other" }]);
      return makeChainResult([]);
    });
    const allowed = await getProjectCentricData();
    expect(allowed).toMatchObject({ eventsToday: 1, overdueTasks: 2, myOpenTasks: 4, taskStats: { todo: 3, inProgress: 1, done: 5, overdue: 2 } });
    // Agenda hari ini tidak lagi mengisi Event Mendatang (CP04B-REV-02).
    expect(allowed.agenda.today).toHaveLength(1);
    expect(allowed.upcomingEvents).toHaveLength(0);
    // CP-04B: 3 statement project-centric + 5 statement agenda (calendar, cuti bersama, libur, project, milestone).
    expect(dbSelectMock).toHaveBeenCalledTimes(8);

    dbSelectMock.mockClear();
    getCurrentUserAccessMock.mockResolvedValue(caps(false));
    const denied = await getProjectCentricData();
    expect(denied.eventsToday).toBe(0);
    expect(denied.upcomingEvents).toEqual([]);
    expect(denied.agenda).toEqual({ today: [], upcoming: [], todayCount: 0, todayCountExact: true });
    // Data project tidak bergantung pada calendar:view sehingga dibaca dari cache; agenda tidak diquery sama sekali.
    expect(dbSelectMock).not.toHaveBeenCalled();

    dbSelectMock.mockClear();
    await getProjectCentricData();
    expect(dbSelectMock).not.toHaveBeenCalled();
    requireCapabilityMock.mockResolvedValue({ user: { id: "user-2" } });
    await getProjectCentricData();
    expect(dbSelectMock).toHaveBeenCalledTimes(3);

    dbSelectMock.mockClear();
    getCurrentUserAccessMock.mockResolvedValue(caps(true));
    const hidden = await getProjectCentricData({ tasks: false, projects: false, myTasks: true, agenda: false, upcoming: false, announcements: false });
    expect(hidden.upcomingEvents).toEqual([]);
    expect(dbSelectMock).toHaveBeenCalledTimes(1);
  });

  it("enforces server-side RBAC in getRoleDashboardData: saldo_cuti:view_all gets hasGlobalCutiApprove=false and partial persuratan only loads permitted sub-scopes", async () => {
    requireSessionMock.mockResolvedValue({ user: { id: "user-2" } });
    getCurrentUserAccessMock.mockResolvedValue({
      role: "staff",
      roleId: 10,
      isSuperAdmin: false,
      capabilities: ["disposisi:view", "saldo_cuti:view_all", "cuti:view"],
    });
    getAttendanceAccessMock.mockResolvedValue({
      userId: "user-2",
      isActive: true,
      isSuperAdmin: false,
      canViewAbsensi: false,
      canViewAllAttendanceReport: false,
    });
    computeScopedKepegawaianMetricsMock.mockResolvedValue({
      attendanceScope: null,
      absensiHadirHariIni: 0,
      absensiHadirTepatWaktuHariIni: 0,
      absensiDinasLuarHariIni: 0,
      absensiTerlambatHariIni: 0,
      absensiAlphaHariIni: 0,
      cutiScope: "mine",
      cutiMenungguApproval: 1,
      cutiDisetujuiBulanIni: 0,
      ownCutiMenunggu: 1,
      ownCutiDisetujuiBulanIni: 0,
      saldoCutiScope: "all",
      ownSisaCutiTahunan: 8,
    });
    getScopedPendingCutiListMock.mockResolvedValue(null);
    dbSelectMock.mockImplementation(() =>
      makeChainResult([{ aktif: 2, belumDibaca: 1 }]),
    );

    const result = await getRoleDashboardData();

    // saldo_cuti:view_all must NEVER pass hasGlobalCutiApprove=true
    expect(getScopedPendingCutiListMock).toHaveBeenCalledWith({
      userId: "user-2",
      hasGlobalCutiApprove: false,
      limit: 5,
    });
    expect(result.pendingCuti).toBeNull();

    // Partial persuratan (disposisi:view only) must NOT return suratMasuk or global analytics
    expect(result.persuratan).toEqual({
      canSuratMasuk: false,
      canSuratKeluar: false,
      disposisiScope: "mine",
      suratMasukBaru: 0,
      suratMasukDiproses: 0,
      suratKeluarReview: 0,
      suratKeluarArsip: 0,
      disposisiAktif: 2,
      disposisiBelumDibaca: 1,
    });
    expect(result.recentSuratMasuk).toBeNull();
    expect(result.stats).toBeNull();
    expect(result.unreadAnnouncements).toBe(0);
  });
});
