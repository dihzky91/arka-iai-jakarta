import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  saveAttendanceGroupVersionDraft: vi.fn(),
  previewAttendanceGroupChange: vi.fn(),
  commitAttendanceGroupChange: vi.fn(),
  discardAttendanceGroupVersionDraft: vi.fn(),
  listAttendanceShifts: vi.fn(),
  createAttendanceShift: vi.fn(),
  createAttendanceShiftVersion: vi.fn(),
}));

vi.mock("@/server/actions/attendance-management", () => actions);

import { GroupScheduleCard } from "@/components/absensi/manage/GroupScheduleCard";

afterEach(() => vi.unstubAllGlobals());

describe("draf percobaan edit jadwal", () => {
  it("tidak menimpa draf yang sudah ada dan membuang drafnya sendiri saat batal", async () => {
    actions.listAttendanceShifts.mockResolvedValue([]);
    actions.createAttendanceShift.mockResolvedValue({
      ok: true,
      versionId: "shift-v1",
    });
    actions.saveAttendanceGroupVersionDraft.mockResolvedValue({
      ok: true,
      versionId: "draf-percobaan",
    });
    actions.previewAttendanceGroupChange.mockResolvedValue({
      ok: true,
      data: { token: "token", affected: [] },
    });
    actions.discardAttendanceGroupVersionDraft.mockResolvedValue({ ok: true });
    const group = {
      id: "g1",
      name: "Grup Uji",
      versions: [{ id: "draf-lama", state: "draft", publishedAt: null }],
    };
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const click = async (label: string) => {
      const button = [...document.querySelectorAll("button")].find(
        (item) => item.textContent === label,
      );
      expect(button, label).toBeDefined();
      await act(async () => button!.click());
    };
    try {
      await act(async () => {
        root.render(
          <GroupScheduleCard
            today="2026-12-12"
            group={group as never}
            shifts={[]}
            locations={[]}
            approverCandidates={[]}
            userName={(id) => id}
            onChanged={() => {}}
          />,
        );
      });

      await click("Simpan jadwal");
      await click("Batal");
      await click("Simpan jadwal");

      expect(
        actions.saveAttendanceGroupVersionDraft.mock.calls.map(
          ([input]) => input.versionId,
        ),
      ).toEqual([undefined, undefined]);
      expect(actions.discardAttendanceGroupVersionDraft.mock.calls).toEqual([
        ["draf-percobaan"],
      ]);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
