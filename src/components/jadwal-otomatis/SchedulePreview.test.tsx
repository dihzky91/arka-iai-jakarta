import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { SchedulePreview } from "./SchedulePreview";
import * as engine from "@/lib/jadwal-otomatis/scheduleSimulator";

it("filters the existing schedule locally, including mixed days, and restores dialog focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected request"));
  const simulate = vi.spyOn(engine, "simulateSchedule");
  try {
    await act(async () =>
      root.render(
        <SchedulePreview
          simulation={{
            effectiveStartDate: "2026-10-31",
            estimatedEndDate: "2026-11-14",
            totalMeetings: 2,
            materiMeetings: 2,
            examMeetings: 1,
            totalSessions: 3,
            sessionRows: [],
            meetings: [
              {
                meetingNumber: 1,
                date: "2026-10-31",
                dayName: "Sabtu",
                kind: "materi",
                detail: "Dasar",
                label: "Sesi 1",
              },
              {
                meetingNumber: 2,
                date: "2026-11-14",
                dayName: "Sabtu",
                kind: "mixed",
                detail: "Gabungan",
                label: "Sesi 2 + Ujian",
              },
            ],
            skippedActiveDates: [
              { date: "2026-11-07", dayName: "Sabtu", reason: "Libur uji" },
            ],
          }}
        />,
      ),
    );
    const list = () => host.querySelector('[role="region"]');
    const button = (name: string, scope: Element = host) =>
      Array.from(scope.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === name,
      )!;
    expect(list()).toHaveTextContent("Oktober 2026");
    expect(list()).toHaveTextContent("November 2026");
    await act(async () => button("Materi").click());
    expect(list()).toHaveTextContent("Gabungan");
    expect(list()).not.toHaveTextContent("Libur uji");
    await act(async () => button("Ujian").click());
    expect(list()).not.toHaveTextContent("Dasar");
    const expand = button("Perbesar");
    await act(async () => expand.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toHaveTextContent("Gabungan");
    await act(async () => button("Libur", dialog).click());
    expect(dialog).toHaveTextContent("Libur uji");
    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await vi.waitFor(() => expect(expand).toHaveFocus());
    expect(button("Libur")).toHaveAttribute("aria-pressed", "true");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(simulate).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
