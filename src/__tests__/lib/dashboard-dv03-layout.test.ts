import { describe, expect, it } from "vitest";
import { packWidgetBlocks } from "@/lib/dashboard-layout";
import { DASHBOARD_WIDGETS, resolveVisibleWidgets } from "@/lib/dashboard-widgets";
import type { Capability } from "@/lib/rbac/capabilities";

const caps: Capability[] = ["projects:view", "calendar:view", "absensi:view"];
const resolve = (
  prefs: Parameters<typeof resolveVisibleWidgets>[0],
  options?: { attendanceRequired?: boolean },
) => resolveVisibleWidgets(prefs, caps, false, true, options);
const keys = (list: { key: string; visible: boolean }[]) => list.filter((w) => w.visible).map((w) => w.key);
const pref = (widgetKey: string, sortOrder: number, visible = true) => ({ widgetKey, sortOrder, visible });
const legacyRegistryOrder = [
  "quick_stats",
  "projects_overview",
  "tasks_overview",
  "my_tasks",
  "upcoming_events",
  "clock_in_out",
  "quick_actions",
];

describe("resolver widget DV-03", () => {
  it("default mengikuti urutan rencana, absensi paling atas", () => {
    expect(keys(resolve(null))).toEqual([
      "clock_in_out",
      "quick_actions",
      "quick_stats",
      "needs_attention",
      "today_agenda",
      "upcoming_events",
      "my_tasks",
      "projects_overview",
      "tasks_overview",
    ]);
  });

  it("menghormati sortOrder tersimpan", () => {
    const order = ["tasks_overview", "needs_attention", "quick_actions", "clock_in_out", "my_tasks",
      "today_agenda", "quick_stats", "projects_overview", "upcoming_events"];
    expect(keys(resolve(order.map((key, i) => pref(key, i))))).toEqual(order);
  });

  it("CP03-REV-03: urutan lama yang searah registry tetap dihormati", () => {
    const prefs = legacyRegistryOrder.map((key, i) => pref(key, i, key !== "my_tasks"));
    const result = keys(resolve(prefs));
    expect(result.filter((key) => legacyRegistryOrder.includes(key))).toEqual(
      legacyRegistryOrder.filter((key) => key !== "my_tasks"),
    );
  });

  it("CP03-REV-03: admin, Aksi Cepat setelah Antrean Persuratan tidak dipindah", () => {
    const prefs = [pref("antrean_persuratan", 0), pref("quick_actions", 1)];
    const result = keys(resolveVisibleWidgets(prefs, [], true, false));
    expect(result.indexOf("antrean_persuratan")).toBeLessThan(result.indexOf("quick_actions"));
  });

  it("preferensi lama yang sudah diurutkan tetap relatif, widget baru disisipkan", () => {
    const custom = ["my_tasks", "quick_actions", "quick_stats", "clock_in_out", "projects_overview"];
    const result = keys(resolve(custom.map((key, i) => pref(key, i))));
    expect(result.filter((key) => custom.includes(key))).toEqual(custom);
    expect(result).toContain("needs_attention");
    expect(result.indexOf("needs_attention")).toBeGreaterThan(result.indexOf("quick_stats"));
  });

  it("key tak dikenal diabaikan", () => {
    expect(keys(resolve([pref("widget_lama", 0), pref("my_tasks", 1)]))).not.toContain("widget_lama");
  });

  it("PO-02: wajib absen memaksa widget tampil, selain itu boleh disembunyikan", () => {
    const hidden = [pref("clock_in_out", 0, false), pref("needs_attention", 1)];
    expect(keys(resolve(hidden))).not.toContain("clock_in_out");
    const forced = resolve(hidden, { attendanceRequired: true });
    expect(forced.find((w) => w.key === "clock_in_out")).toMatchObject({ visible: true, alwaysVisible: true });
  });

  it("CP03-REV-04: Statistik Cepat dapat disembunyikan, termasuk saat wajib absen", () => {
    const prefs = [pref("quick_stats", 0, false), pref("clock_in_out", 1, false)];
    expect(resolve(prefs, { attendanceRequired: true }).find(w => w.key === "quick_stats"))
      .toMatchObject({ visible: false, alwaysVisible: false });
    expect(resolve(prefs, { attendanceRequired: true }).find(w => w.key === "clock_in_out")?.visible).toBe(true);
  });

  it("PO-02 tidak membuka widget tanpa absensi:view", () => {
    const result = resolveVisibleWidgets(null, ["projects:view"], false, true, { attendanceRequired: true });
    expect(result.map((w) => w.key)).not.toContain("clock_in_out");
  });

  it("agenda hari ini hanya untuk mode project dengan calendar:view", () => {
    expect(resolveVisibleWidgets(null, caps, false, false).map((w) => w.key)).not.toContain("today_agenda");
    expect(resolveVisibleWidgets(null, ["projects:view"], false, true).map((w) => w.key)).not.toContain("today_agenda");
  });
});

describe("auto-packing", () => {
  const spans = (list: string[]) => packWidgetBlocks(list).map((b) => `${b.keys.join("+")}:${b.span}`);

  it("memasangkan widget setengah lebar tanpa mengubah urutan", () => {
    expect(spans(["clock_in_out", "my_tasks", "tasks_overview", "projects_overview", "quick_actions"])).toEqual([
      "clock_in_out:full",
      "my_tasks:half",
      "tasks_overview:half",
      "projects_overview:full",
      "quick_actions:full",
    ]);
  });

  it("menggabungkan kartu metrik berurutan", () => {
    expect(spans(["metric_persuratan", "metric_keuangan", "antrean_persuratan"])).toEqual([
      "metric_persuratan+metric_keuangan:full",
      "antrean_persuratan:full",
    ]);
  });

  it("tidak pernah menyisakan kolom kosong untuk semua subset", () => {
    const all = DASHBOARD_WIDGETS.map((w) => w.key);
    for (let mask = 0; mask < 1 << all.length; mask += 7) {
      const subset = all.filter((_, i) => mask & (1 << i));
      const blocks = packWidgetBlocks(subset);
      expect(blocks.flatMap((b) => b.keys)).toEqual(subset);
      for (let i = 0; i < blocks.length; i++) {
        if (blocks[i]!.span === "full") continue;
        expect(blocks[i + 1]?.span).toBe("half");
        i++;
      }
    }
  });
});
