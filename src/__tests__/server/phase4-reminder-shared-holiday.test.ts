import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

const {
  dbMock,
  markMock,
  recordHistoryMock,
  requirePermissionMock,
  auditMock,
  configMock,
} = vi.hoisted(() => ({
  dbMock: { transaction: vi.fn() },
  markMock: vi.fn(),
  recordHistoryMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  auditMock: vi.fn(),
  configMock: vi.fn(),
}));

vi.mock("@/server/db", () => ({ db: dbMock }));
vi.mock("@/server/lib/attendance-reminders", () => ({
  markAttendanceReminderScopeDirty: markMock,
}));
vi.mock("@/server/lib/attendance-holidays", () => ({
  recordHolidaySourceHistory: recordHistoryMock,
}));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog: auditMock }));
vi.mock("@/server/lib/saldo-cuti", () => ({
  getKonfigurasiCutiInternal: configMock,
}));
vi.mock("@/server/actions/auth", () => ({
  requirePermission: requirePermissionMock,
  requireSession: vi.fn(),
  requireAnyCapability: vi.fn(),
}));
vi.mock("@/server/actions/jadwal-otomatis/kelasOtomatis", () => ({
  regenerateScheduleForKelas: vi.fn(),
}));

import {
  createGlobalHoliday,
  deleteGlobalHoliday,
} from "@/server/actions/jadwal-otomatis/holidays";
import {
  createCutiBersama,
  deleteCutiBersama,
} from "@/server/actions/saldoCuti";
import { updateTag } from "next/cache";
import { cutiBersama } from "@/server/db/schema";

describe("F4.1-REV-04 — shared holiday mutations mark reminder scope in-transaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({ user: { id: "u-admin" } });
    configMock.mockResolvedValue({ maksimalPotongCutiBersama: 5 });
  });

  it("marks national holiday dates on create within the same tx", async () => {
    const tx = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
      insert: () => ({
        values: () => ({ onConflictDoNothing: async () => undefined }),
      }),
    };
    dbMock.transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));

    const res = await createGlobalHoliday({
      date: "2026-12-25",
      endDate: "2026-12-26",
      name: "Libur Sintetis",
    });

    expect(res.ok).toBe(true);
    expect(updateTag).toHaveBeenCalledWith("dashboard-agenda"); // CP04B-REV-01
    expect(markMock).toHaveBeenCalledTimes(1);
    expect(markMock.mock.calls[0]![0]).toBe(tx);
    expect(markMock.mock.calls[0]![1]).toMatchObject({
      workDates: ["2026-12-25", "2026-12-26"],
      reason: "shared_holiday_upserted",
    });
  });

  it("marks the freed date on national holiday delete", async () => {
    const tx = {
      delete: () => ({
        where: () => ({
          returning: async () => [
            { id: "h1", date: "2026-12-25", name: "Libur Sintetis" },
          ],
        }),
      }),
    };
    dbMock.transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));

    const res = await deleteGlobalHoliday("h1");

    expect(res.ok).toBe(true);
    expect(updateTag).toHaveBeenCalledWith("dashboard-agenda"); // CP04B-REV-01
    expect(markMock).toHaveBeenCalledTimes(1);
    expect(markMock.mock.calls[0]![1]).toMatchObject({
      workDates: ["2026-12-25"],
      reason: "shared_holiday_deleted",
    });
  });

  it("marks the date on cuti bersama create", async () => {
    const tx = {
      select: () => ({
        from: (table: unknown) => ({
          where: () => {
            if (table === cutiBersama) {
              // count query di-await langsung; cek duplikat memakai .limit(1)
              return Object.assign(Promise.resolve([{ total: 0 }]), {
                limit: async () => [],
              });
            }
            return Object.assign(Promise.resolve([]), {
              limit: async () => [],
            });
          },
        }),
      }),
      insert: () => ({
        values: () => ({
          returning: async () => [{ id: 77, memotongSaldo: true }],
        }),
      }),
      update: () => ({
        set: () => ({ where: async () => undefined }),
      }),
    };
    dbMock.transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));

    const res = await createCutiBersama({
      tahun: 2026,
      tanggal: "2026-12-24",
      keterangan: "Cuti Bersama Sintetis",
    });

    expect(res.ok).toBe(true);
    expect(updateTag).toHaveBeenCalledWith("dashboard-agenda"); // CP04B-REV-01
    expect(markMock).toHaveBeenCalledTimes(1);
    expect(markMock.mock.calls[0]![0]).toBe(tx);
    expect(markMock.mock.calls[0]![1]).toMatchObject({
      workDates: ["2026-12-24"],
      reason: "shared_holiday_upserted",
    });
  });

  it("marks the freed date on cuti bersama delete", async () => {
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [
              {
                id: 77,
                tahun: 2026,
                tanggal: "2026-12-24",
                keterangan: "Cuti Bersama Sintetis",
                memotongSaldo: false,
              },
            ],
          }),
        }),
      }),
      delete: () => ({ where: async () => undefined }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    };
    dbMock.transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));

    const res = await deleteCutiBersama(77);

    expect(res.ok).toBe(true);
    expect(updateTag).toHaveBeenCalledWith("dashboard-agenda"); // CP04B-REV-01
    expect(markMock).toHaveBeenCalledTimes(1);
    expect(markMock.mock.calls[0]![1]).toMatchObject({
      workDates: ["2026-12-24"],
      reason: "shared_holiday_deleted",
    });
  });
});
