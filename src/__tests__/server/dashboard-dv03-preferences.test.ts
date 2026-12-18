import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getUserDashboardPreferences,
  saveUserDashboardPreferences,
} from "@/server/actions/dashboard-preferences";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { isAttendanceRequired } from "@/server/lib/dashboard-attendance-requirement";
import { findOpenPenugasanSession } from "@/server/lib/attendance-penugasan";
import { getRolloutMode } from "@/server/lib/attendance-notification-rollout";
import { resolveVisibleWidgets } from "@/lib/dashboard-widgets";

type Row = { userId: string; widgetKey: string; visible: boolean; sortOrder: number };
const state = vi.hoisted(() => ({ rows: [] as unknown[], memberships: [] as unknown[] }));
const params = (condition: SQL) => new PgDialect().sqlToQuery(condition).params as string[];

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/auth", () => ({
  requireSession: vi.fn(async () => ({ user: { id: "u1" } })),
  getCurrentUserAccess: vi.fn(),
}));
vi.mock("@/server/lib/attendance-penugasan", () => ({ findOpenPenugasanSession: vi.fn() }));
vi.mock("@/server/lib/attendance-notification-rollout", () => ({ getRolloutMode: vi.fn() }));
vi.mock("@/server/db", () => {
  const tx = {
    delete: () => ({
      where: async (condition: SQL) => {
        const [userId, ...keys] = params(condition);
        state.rows = (state.rows as Row[]).filter((r) => r.userId !== userId || !keys.includes(r.widgetKey));
      },
    }),
    insert: () => ({
      values: async (values: Row[]) => {
        state.rows.push(...values);
      },
    }),
  };
  return {
    db: {
      transaction: async (fn: (t: typeof tx) => Promise<void>) => fn(tx),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => state.memberships,
            orderBy: async () => [...(state.rows as Row[])].sort((a, b) => a.sortOrder - b.sortOrder),
          }),
        }),
      }),
    },
  };
});

const access = (capabilities: string[], isSuperAdmin = false) =>
  vi.mocked(getCurrentUserAccess).mockResolvedValue({ role: "staff", roleId: null, isSuperAdmin, capabilities } as never);
const pref = (widgetKey: string, sortOrder: number, visible = true) => ({ widgetKey, sortOrder, visible });
const stored = () => (state.rows as Row[]).map((r) => `${r.widgetKey}:${r.sortOrder}:${r.visible}`).sort();

beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [];
  state.memberships = [];
  access(["projects:view", "absensi:view", "calendar:view"]);
});

describe("saveUserDashboardPreferences", () => {
  it("persisten setelah dibaca ulang", async () => {
    await expect(saveUserDashboardPreferences([pref("my_tasks", 0), pref("clock_in_out", 1, false), pref("needs_attention", 2)])).resolves.toEqual({ ok: true });
    const reloaded = await getUserDashboardPreferences();
    const order = resolveVisibleWidgets(reloaded, ["projects:view", "absensi:view"], false, true)
      .map((w) => w.key)
      .filter((key) => key === "my_tasks" || key === "clock_in_out");
    expect(order).toEqual(["my_tasks", "clock_in_out"]);
  });

  it("mempertahankan preferensi widget yang tidak dikirim dan milik user lain", async () => {
    state.rows = [
      { userId: "u1", ...pref("metric_keuangan", 3, false) },
      { userId: "u2", ...pref("my_tasks", 9, false) },
      { userId: "u1", ...pref("my_tasks", 5, false) },
    ];
    await saveUserDashboardPreferences([pref("my_tasks", 0)]);
    expect(stored()).toEqual(["metric_keuangan:3:false", "my_tasks:0:true", "my_tasks:9:false"]);
  });

  it("CP03-REV-04: menghapus duplikat dan menghormati visibilitas Statistik Cepat", async () => {
    await saveUserDashboardPreferences([pref("quick_stats", 0, false), pref("quick_stats", 1, true)]);
    expect(stored()).toEqual(["quick_stats:0:false"]);
    const reloaded = await getUserDashboardPreferences();
    expect(resolveVisibleWidgets(reloaded, ["projects:view"], false, true).find(w => w.key === "quick_stats")?.visible).toBe(false);
  });

  it.each([
    ["widget tak dikenal", [pref("hack", 0)]],
    ["tanpa capability", [pref("metric_keuangan", 0)]],
    ["sortOrder negatif", [pref("my_tasks", -1)]],
    ["field tambahan", [{ ...pref("my_tasks", 0), userId: "u2" }]],
    ["terlalu banyak", Array.from({ length: 40 }, (_, i) => pref("my_tasks", i))],
    ["bukan array", "x" as never],
  ])("menolak %s tanpa menulis", async (_name, payload) => {
    state.rows = [{ userId: "u1", ...pref("my_tasks", 2) }];
    const result = await saveUserDashboardPreferences(payload);
    expect(result.ok).toBe(false);
    expect(stored()).toEqual(["my_tasks:2:true"]);
  });

  it("super admin boleh menyimpan widget apa pun", async () => {
    access([], true);
    await expect(saveUserDashboardPreferences([pref("metric_keuangan", 0)])).resolves.toEqual({ ok: true });
  });
});

describe("isAttendanceRequired (PO-02)", () => {
  const status = (over: object = {}) => ({ record: null, ...over }) as never;
  const check = (role: string | null, clockStatus: never) => isAttendanceRequired({ userId: "u1", role, clockStatus });

  beforeEach(() => {
    vi.mocked(findOpenPenugasanSession).mockResolvedValue(null);
    vi.mocked(getRolloutMode).mockResolvedValue("on");
  });

  it("akun nonaktif (status null) tidak wajib", async () => {
    state.memberships = [{}];
    await expect(check("staff", null as never)).resolves.toBe(false);
  });

  it("sesi reguler atau Penugasan terbuka wajib", async () => {
    await expect(check("viewer", status({ record: { jamMasuk: "a", jamPulang: null } }))).resolves.toBe(true);
    await expect(check("viewer", status({ managed: { penugasanSessions: [{ jamMasuk: "a", jamPulang: null }] } }))).resolves.toBe(true);
    vi.mocked(findOpenPenugasanSession).mockResolvedValue({} as never);
    await expect(check("viewer", status())).resolves.toBe(true);
  });

  it("membership aktif hari ini wajib", async () => {
    state.memberships = [{ userId: "u1" }];
    await expect(check("pejabat", status())).resolves.toBe(true);
  });

  it.each([
    ["staff", "off", true],
    ["staff", "pilot", false],
    ["staff", "on", false],
    ["pejabat", "off", false],
    ["viewer", "off", false],
  ] as const)("tanpa membership: %s, rollout %s -> %s", async (role, mode, expected) => {
    vi.mocked(getRolloutMode).mockResolvedValue(mode);
    await expect(check(role, status())).resolves.toBe(expected);
  });
});
