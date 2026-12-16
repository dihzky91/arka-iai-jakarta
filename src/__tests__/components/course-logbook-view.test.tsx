import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WeekendBriefingWorkspace } from "@/server/actions/jadwal-ujian/catatanWeekend";

const mocks = vi.hoisted(() => ({ push: vi.fn(), resolve: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/ui/html-editor", () => ({ HtmlEditor: () => <div data-testid="editor" /> }));
vi.mock("@/server/actions/jadwal-ujian/catatanWeekend", () => ({
  acknowledgeWeekendBriefing: vi.fn(), createWeekendComment: vi.fn(), createWeekendLogbookEntry: vi.fn(),
  deleteWeekendComment: vi.fn(), deleteWeekendLogbookEntry: vi.fn(), resolveWeekendLogbookFollowup: mocks.resolve,
  saveWeekendBriefingSummary: vi.fn(), setWeekendBriefingPic: vi.fn(), uploadWeekendAttachment: vi.fn(),
}));
import { CatatanWeekendView } from "@/components/jadwal-ujian/CatatanWeekendView";
import { buildWeekendReportHtml } from "@/components/jadwal-ujian/catatan-weekend-print";

const weekdays: WeekendBriefingWorkspace = {
  periodType: "weekdays", defaultEventDate: "2026-12-16", canWrite: false, canManage: false,
  weekendStartDate: "2026-12-14", weekendEndDate: "2026-12-18", briefing: null, picUser: null,
  defaultTitle: "Catatan Kursus Weekdays", autoSessions: [], locationSummary: [], comments: [],
  acks: [], logbookEntries: [], activityLogs: [], recentWeekends: [], staffOptions: [],
  currentUserId: "viewer", carryPage: 1, archivePage: 1, hasMoreCarry: false, hasMoreArchive: false,
  carriedFollowups: [{id:"synthetic-note", sourceDate:"2026-12-07", eventDate:"2026-12-11", deskripsi:"Konfirmasi pengajar", kelasNama:"Kelas uji", createdByName:"Staf uji"}],
};

let root: Root | undefined;
let container: HTMLDivElement;
async function render(node: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(node));
}
const byText = (value: string) => [...container.querySelectorAll("*")].find(el => el.textContent?.trim() === value && ![...el.children].some(child => child.textContent?.trim() === value));
afterEach(async () => { if (root) await act(async () => root?.unmount()); root = undefined; container?.remove(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("course logbook view", () => {
  it("shows weekday period, original carry reference and readonly view without PIC", async () => {
    await render(<CatatanWeekendView initialData={weekdays} />);
    expect(byText("Catatan Kursus Weekdays")).toBeTruthy();
    expect(byText("Konfirmasi pengajar")).toBeTruthy();
    expect(byText("Buka periode asal")?.getAttribute("href")).toBe("/jadwal-ujian/catatan-weekend?period=weekdays&date=2026-12-07");
    expect(byText("PIC Staf Admin Weekend")).toBeUndefined();
    expect(byText("Tulis Catatan Utama")).toBeUndefined();
    expect(byText("Selesaikan")).toBeUndefined();
    await act(async () => { container.querySelector('button[aria-label="Weekend (Sab–Min)"]')?.dispatchEvent(new MouseEvent("click", {bubbles:true})); });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith("/jadwal-ujian/catatan-weekend?period=weekend&date=2026-12-14");
  });
  it("keeps weekend PIC and enables writer controls", async () => {
    await render(<CatatanWeekendView initialData={{...weekdays, periodType:"weekend", weekendStartDate:"2026-12-19", weekendEndDate:"2026-12-20", canWrite:true, defaultTitle:"Catatan Admin Weekend"}} />);
    expect(byText("PIC Staf Admin Weekend")).toBeTruthy();
    expect(byText("Tulis Catatan Utama")).toBeTruthy();
    expect(byText("Selesaikan")).toBeTruthy();
  });
  it("prints weekdays without weekend confirmation and preserves weekend print", () => {
    const html = buildWeekendReportHtml(weekdays, weekdays.defaultTitle);
    expect(html).toContain("Logbook Weekdays");
    expect(html).not.toContain("5. Konfirmasi Staf");
    expect(buildWeekendReportHtml({...weekdays, periodType:"weekend"}, "Weekend")).toContain("5. Konfirmasi Staf");
  });
});
