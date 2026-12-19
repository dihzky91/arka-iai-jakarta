import { describe, expect, it } from "vitest";
import { resolveDashboardTab, roleDashboardSelection, projectDashboardSelection } from "@/lib/dashboard-fetch-plan";

describe("DV-04 selective dashboard fetch", () => {
  it("blocks unauthorized, unknown, and partially authorized analytics tabs", () => {
    expect(resolveDashboardTab("keuangan", ["projects:view"], false)).toBe("ringkasan");
    expect(resolveDashboardTab("analitik", ["surat_masuk:view"], false)).toBe("ringkasan");
    expect(resolveDashboardTab("constructor", [], false)).toBe("ringkasan");
    expect(resolveDashboardTab(["keuangan"], [], true)).toBe("ringkasan");
    expect(resolveDashboardTab("analitik", [], true)).toBe("analitik");
  });

  it("only selects the requested tab's data", () => {
    const selected = roleDashboardSelection("sertifikat", ["needs_attention", "clock_in_out"]);
    expect(Object.entries(selected).filter(([, on]) => on).map(([key]) => key)).toEqual(["sertifikat"]);
    expect(roleDashboardSelection("analitik", []).stats).toBe(true);
    expect(roleDashboardSelection("analitik", []).persuratan).toBe(false);
  });

  it("only selects role metrics needed for visible summary widgets", () => {
    expect(roleDashboardSelection("ringkasan", ["metric_sertifikat"]).sertifikat).toBe(true);
    expect(roleDashboardSelection("ringkasan", ["metric_sertifikat"]).kepegawaian).toBe(false);
    expect(roleDashboardSelection("ringkasan", ["needs_attention"]).persuratan).toBe(true);
    expect(roleDashboardSelection("ringkasan", ["needs_attention"]).stats).toBe(false);
  });

  it("does not load project/agenda datasets for hidden widgets", () => {
    expect(projectDashboardSelection(["my_tasks"])).toEqual({ tasks: false, projects: false, myTasks: true, agenda: false, upcoming: false, announcements: false });
    expect(projectDashboardSelection(["upcoming_events"])).toMatchObject({ agenda: false, upcoming: true });
    expect(projectDashboardSelection(["today_agenda"])).toMatchObject({ agenda: true, upcoming: false });
    expect(projectDashboardSelection(["quick_stats"])).toEqual({ tasks: true, projects: false, myTasks: false, agenda: true, upcoming: false, announcements: true });
  });
});
