import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/lib/dashboard-revalidate", () => ({ revalidateDashboardTag: vi.fn() }));
vi.mock("@/server/actions/statistics", () => ({ revalidateDashboardTag: vi.fn() }));

import {
  calculateLateMinutesFromInstant,
  calculateShiftDurationMinutes,
  computeShiftInstants,
  doShiftIntervalsOverlap,
  getIsoWeekdayForJakartaDate,
  isValidHHmm,
  isValidIsoDate,
  validateShiftDefinition,
} from "@/lib/absensi-utils";
import {
  validateFixedWeekdaysNoOverlap,
  validateFutureEffectiveDate,
} from "@/server/lib/attendance-schedule";
import {
  evaluateSharedHolidayFromLoaded,
  resolveSharedHolidayForDate,
} from "@/server/lib/attendance-holidays";
import {
  SEED_ATTENDANCE_CODES,
  SEED_ATTENDANCE_IDS,
  seedAttendanceManagement,
} from "../../../scripts/seed-attendance-management";
import {
  absensiConfig,
  absensiLocations,
  attendanceFixedWeekdays,
  attendanceGroupLocations,
  attendanceGroupMemberships,
  attendanceGroups,
  attendanceGroupVersions,
  attendanceHolidaySourceHistory,
  attendanceShifts,
  attendanceShiftVersions,
  cutiBersama,
  nationalHolidays,
} from "@/server/db/schema";
import { INVALID_SHIFT_CASES } from "@/__tests__/fixtures/attendance-phase2.fixtures";

describe("Fase 2 — A-01 (Waktu/Shift WIB), A-02 (Overlap & Effective Date), A-03 (Libur As-Of), A-08 (Idempotent Seed)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("A-01: parses Jakarta workDate/HH:mm, overnight 22:00-06:00 +1, midnight 00:00, year rollover, tolerance 0/120, and rejects all invalid shifts", () => {
    expect(isValidIsoDate("2026-12-31")).toBe(true);
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidHHmm("00:00")).toBe(true);
    expect(isValidHHmm("23:59")).toBe(true);
    expect(isValidHHmm("24:00")).toBe(false);
    expect(isValidHHmm("25:00")).toBe(false);

    // ISO weekday independen timezone host (2026-12-07 Senin = 1, 2026-12-13 Minggu = 7)
    expect(getIsoWeekdayForJakartaDate("2026-12-07")).toBe(1);
    expect(getIsoWeekdayForJakartaDate("2026-12-13")).toBe(7);

    // Shift malam lintas tahun: 2026-12-31 22:00 WIB -> 2027-01-01 06:00 WIB
    const overnight = computeShiftInstants("2026-12-31", {
      startTime: "22:00",
      endTime: "06:00",
      endDayOffset: 1,
    });
    expect(overnight.workDate).toBe("2026-12-31");
    expect(overnight.endWorkDate).toBe("2027-01-01");
    expect(overnight.startsAt.toISOString()).toBe("2026-12-31T15:00:00.000Z"); // 22:00 WIB
    expect(overnight.endsAt.toISOString()).toBe("2026-12-31T23:00:00.000Z"); // 06:00 WIB +1
    expect(overnight.clockInWindowStart.toISOString()).toBe("2026-12-31T11:00:00.000Z"); // 18:00 WIB
    expect(overnight.clockOutWindowEnd.toISOString()).toBe("2027-01-01T07:00:00.000Z"); // 14:00 WIB +1
    expect(calculateShiftDurationMinutes("22:00", "06:00", 1)).toBe(480);

    // Shift mulai tengah malam 00:00 WIB (window clock-in buka 20:00 WIB hari sebelumnya)
    const midnight = computeShiftInstants("2026-12-15", {
      startTime: "00:00",
      endTime: "08:00",
      endDayOffset: 0,
    });
    expect(midnight.startsAt.toISOString()).toBe("2026-12-14T17:00:00.000Z");
    expect(midnight.clockInWindowStart.toISOString()).toBe("2026-12-14T13:00:00.000Z");

    // Toleransi 0 & 120 menit
    expect(
      validateShiftDefinition({
        startTime: "00:00",
        endTime: "08:00",
        endDayOffset: 0,
        lateToleranceMinutes: 120,
      }).ok,
    ).toBe(true);
    expect(
      calculateLateMinutesFromInstant(
        new Date("2026-12-14T19:00:00.000Z"), // 02:00 WIB (tepat 120 menit)
        midnight.startsAt,
        120,
      ),
    ).toBe(0);
    expect(
      calculateLateMinutesFromInstant(
        new Date("2026-12-14T19:01:00.000Z"), // 02:01 WIB (121 menit)
        midnight.startsAt,
        120,
      ),
    ).toBe(121);

    // Semua 6 kasus invalid dari fixture harus ditolak
    for (const bad of INVALID_SHIFT_CASES) {
      const check = validateShiftDefinition(bad);
      expect(check.ok).toBe(false);
    }
  });

  it("A-02: validates future effective date (min tomorrow WIB & before shift window opens) and detects adjacent-day shift overlap", () => {
    // 2026-12-10 15:00 WIB = 2026-12-10T08:00:00Z
    const nowAfternoon = new Date("2026-12-10T08:00:00.000Z");
    expect(validateFutureEffectiveDate("2026-12-10", nowAfternoon).ok).toBe(false); // hari ini ditolak
    expect(validateFutureEffectiveDate("2026-12-09", nowAfternoon).ok).toBe(false); // kemarin ditolak
    expect(validateFutureEffectiveDate("2026-12-11", nowAfternoon, "09:00").ok).toBe(true); // besok 09:00 ok

    // 2026-12-10 21:00 WIB = 2026-12-10T14:00:00Z -> window shift 00:00 besok sudah buka sejak 20:00 WIB!
    const nowNight = new Date("2026-12-10T14:00:00.000Z");
    expect(validateFutureEffectiveDate("2026-12-11", nowNight, "00:00").ok).toBe(false);
    expect(validateFutureEffectiveDate("2026-12-12", nowNight, "00:00").ok).toBe(true);

    // Adjacent overlap: Minggu 22:00-06:00 +1 bertumpuk dengan Senin 05:00-13:00
    const overlappingWeek = new Map([
      [7, { startTime: "22:00", endTime: "06:00", endDayOffset: 1 as const, shiftName: "Malam" }],
      [1, { startTime: "05:00", endTime: "13:00", endDayOffset: 0 as const, shiftName: "Pagi" }],
    ]);
    expect(validateFixedWeekdaysNoOverlap(overlappingWeek).ok).toBe(false);

    // Non-overlapping: Minggu 22:00-06:00 +1 menyentuh tepat Senin 06:00-14:00 (valid)
    const touchingWeek = new Map([
      [7, { startTime: "22:00", endTime: "06:00", endDayOffset: 1 as const, shiftName: "Malam" }],
      [1, { startTime: "06:00", endTime: "14:00", endDayOffset: 0 as const, shiftName: "Pagi" }],
    ]);
    expect(validateFixedWeekdaysNoOverlap(touchingWeek).ok).toBe(true);
    expect(
      doShiftIntervalsOverlap(
        computeShiftInstants("2026-12-13", { startTime: "22:00", endTime: "06:00", endDayOffset: 1 }),
        computeShiftInstants("2026-12-14", { startTime: "06:00", endTime: "14:00", endDayOffset: 0 }),
      ),
    ).toBe(false);
  });

  it("A-03: resolves shared holiday history as-of freeze cutoff so post-freeze edits do not retroactively alter frozen days", async () => {
    const freezeAt = new Date("2026-12-25T05:00:00.000Z"); // 12:00 WIB
    const beforeFreeze = new Date("2026-12-24T08:00:00.000Z");
    const afterFreeze = new Date("2026-12-25T06:00:00.000Z");

    const loaded = {
      nationalByDate: new Map<string, string>(), // dihapus setelah freeze
      cutiBersamaByDate: new Map([["2026-12-26", "Cuti Bersama Natal"]]),
      historyByKey: new Map([
        [
          "national_holiday:2026-12-25",
          [
            {
              id: "hsh_2",
              operation: "delete",
              label: "Natal",
              changedAt: afterFreeze,
            },
            {
              id: "hsh_1",
              operation: "upsert",
              label: "Hari Raya Natal",
              changedAt: beforeFreeze,
            },
          ],
        ],
        [
          "cuti_bersama:2026-12-26",
          [
            {
              id: "hsh_cb_1",
              operation: "upsert",
              label: "Cuti Bersama Natal",
              changedAt: afterFreeze,
            },
          ],
        ],
      ]),
    };

    // As-of freezeAt: 2026-12-25 tetap Libur Nasional (penghapusan terjadi setelah freeze)
    const asOfNatal = evaluateSharedHolidayFromLoaded("2026-12-25", loaded, freezeAt);
    expect(asOfNatal.nationalHoliday).toEqual({ label: "Hari Raya Natal" });

    // Preview tanpa asOf: melihat state live terbaru (sudah dihapus)
    const liveNatal = evaluateSharedHolidayFromLoaded("2026-12-25", loaded, null);
    expect(liveNatal.nationalHoliday).toBeNull();

    // As-of freezeAt: 2026-12-26 belum dibuat sebelum freeze -> null saat as-of, tapi muncul saat preview
    const asOfCb = evaluateSharedHolidayFromLoaded("2026-12-26", loaded, freezeAt);
    expect(asOfCb.cutiBersama).toBeNull();
    const liveCb = evaluateSharedHolidayFromLoaded("2026-12-26", loaded, null);
    expect(liveCb.cutiBersama).toEqual({ label: "Cuti Bersama Natal" });

    // Verify single-date helper returns clean structure when executor is mocked
    const fakeExec = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
            orderBy: () => Promise.resolve([]),
          }),
        }),
      }),
    };
    const emptyRes = await resolveSharedHolidayForDate("2026-12-30", {
      asOf: null,
      executor: fakeExec as never,
    });
    expect(emptyRes).toEqual({ nationalHoliday: null, cutiBersama: null });
  });

  it("A-08: seedAttendanceManagement is idempotent across reruns, preserves legacy config/sites, and does not auto-enroll employees", async () => {
    const store = {
      config: [
        {
          id: 1,
          namaLokasi: "Kantor Pusat Demo",
          officeLat: -6.2088,
          officeLng: 106.8456,
          radiusMeter: 150,
          wajibGpsWfo: true,
          weekdayJamMasuk: "09:00",
          weekdayJamPulang: "18:00",
          weekendJamMasuk: "09:00",
          weekendJamPulang: "17:00",
          toleransiTerlambatMenit: 10,
        },
      ],
      locations: [
        {
          id: 10,
          namaLokasi: "Site Ujian Demo",
          lat: -6.2245,
          lng: 106.8095,
          radiusMeter: 120,
          isActive: true,
        },
      ] as Array<{
        id: number;
        namaLokasi: string;
        lat: number;
        lng: number;
        radiusMeter: number;
        isActive: boolean;
      }>,
      natHolidays: [{ date: "2026-12-25", name: "Hari Raya Natal" }],
      cbHolidays: [{ tanggal: "2026-12-26", keterangan: "Cuti Bersama" }],
      shifts: new Map<string, Record<string, unknown>>(),
      shiftVersions: new Map<string, Record<string, unknown>>(),
      groups: new Map<string, Record<string, unknown>>(),
      groupVersions: new Map<string, Record<string, unknown>>(),
      groupLocations: new Map<string, Record<string, unknown>>(),
      fixedWeekdays: new Map<string, Record<string, unknown>>(),
      holidayHistory: new Map<string, Record<string, unknown>>(),
      memberships: new Map<string, Record<string, unknown>>(),
    };
    let nextLocId = 11;

    const fakeExec = {
      select: () => ({
        from: (table: unknown) => {
          const rows =
            table === absensiConfig
              ? store.config
              : table === absensiLocations
                ? store.locations
                : table === nationalHolidays
                  ? store.natHolidays
                  : table === cutiBersama
                    ? store.cbHolidays
                    : [];
          return Object.assign(Promise.resolve(rows), {
            limit: () => Promise.resolve(rows.slice(0, 1)),
            orderBy: () => Promise.resolve(rows),
          });
        },
      }),
      insert: (table: unknown) => ({
        values: (raw: unknown) => {
          const items = (Array.isArray(raw) ? raw : [raw]) as Array<
            Record<string, unknown>
          >;
          if (table === absensiLocations) {
            const created = {
              id: nextLocId++,
              namaLokasi: String(items[0]!.namaLokasi),
              lat: Number(items[0]!.lat),
              lng: Number(items[0]!.lng),
              radiusMeter: Number(items[0]!.radiusMeter),
              isActive: Boolean(items[0]!.isActive),
            };
            store.locations.push(created);
            return { returning: () => Promise.resolve([created]) };
          }
          return {
            onConflictDoNothing: () => {
              for (const item of items) {
                if (table === attendanceShifts && !store.shifts.has(String(item.id))) {
                  store.shifts.set(String(item.id), item);
                } else if (
                  table === attendanceShiftVersions &&
                  !store.shiftVersions.has(String(item.id))
                ) {
                  store.shiftVersions.set(String(item.id), item);
                } else if (
                  table === attendanceGroups &&
                  !store.groups.has(String(item.id))
                ) {
                  store.groups.set(String(item.id), item);
                } else if (
                  table === attendanceGroupVersions &&
                  !store.groupVersions.has(String(item.id))
                ) {
                  store.groupVersions.set(String(item.id), item);
                } else if (table === attendanceGroupLocations) {
                  const key = `${item.groupVersionId}:${item.locationId}`;
                  if (!store.groupLocations.has(key)) {
                    store.groupLocations.set(key, item);
                  }
                } else if (table === attendanceFixedWeekdays) {
                  const key = `${item.groupVersionId}:${item.isoWeekday}`;
                  if (!store.fixedWeekdays.has(key)) {
                    store.fixedWeekdays.set(key, item);
                  }
                } else if (
                  table === attendanceHolidaySourceHistory &&
                  !store.holidayHistory.has(String(item.id))
                ) {
                  store.holidayHistory.set(String(item.id), item);
                } else if (
                  table === attendanceGroupMemberships &&
                  !store.memberships.has(String(item.id))
                ) {
                  store.memberships.set(String(item.id), item);
                }
              }
              return Promise.resolve([]);
            },
          };
        },
      }),
    };

    const run1 = await seedAttendanceManagement(fakeExec as never, {
      effectiveFrom: "2026-12-15",
      now: new Date("2026-12-10T03:00:00.000Z"),
    });
    const run2 = await seedAttendanceManagement(fakeExec as never, {
      effectiveFrom: "2026-12-15",
      now: new Date("2026-12-10T03:00:00.000Z"),
    });

    // Idempoten: kedua run menghasilkan summary, count, dan ID yang persis sama
    expect(run2).toEqual(run1);
    expect(run1.groupId).toBe(SEED_ATTENDANCE_IDS.groupCompat);
    expect(run1.shiftIds).toEqual([
      SEED_ATTENDANCE_IDS.shiftWeekday,
      SEED_ATTENDANCE_IDS.shiftWeekend,
    ]);
    expect(store.shifts.size).toBe(2);
    expect(store.shifts.get(SEED_ATTENDANCE_IDS.shiftWeekday)?.code).toBe(
      SEED_ATTENDANCE_CODES.shiftWeekday,
    );
    expect(store.locations).toHaveLength(2); // 1 site existing + 1 kantor utama termaterialisasi
    expect(store.groupLocations.size).toBe(2);
    expect(store.fixedWeekdays.size).toBe(7);
    expect(store.holidayHistory.size).toBe(2);
    // D-05 butir 5: tidak mengaktifkan anggota otomatis
    expect(run1.enrolledPilotCount).toBe(0);
    expect(store.memberships.size).toBe(0);
  });
});
