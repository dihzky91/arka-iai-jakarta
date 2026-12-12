import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  AttendanceCorrectionDetail,
  type AttendanceCorrectionDetailData,
} from "@/components/absensi/AttendanceCorrectionDetail";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/server/actions/attendance-correction", () => ({}));
vi.mock("@/server/actions/attendance-management", () => ({}));

it("renders a missing proposed time and an absent original clock time in the timeline", () => {
  const proposedInAt = "2026-12-11T02:00:00.000Z";
  const createdAt = "2026-12-12T03:00:00.000Z";
  const initial: AttendanceCorrectionDetailData = {
    scope: "mine",
    request: {
      id: "test-correction",
      workDate: "2026-12-11",
      state: "disetujui",
      requesterName: "Pegawai Uji",
      approverName: "Approver Uji",
      proposedInAt,
      proposedOutAt: null,
      createdAt,
      events: [
        {
          id: "test-submit",
          action: "submit",
          oldState: null,
          newState: "diajukan",
          beforeValues: null,
          afterValues: { proposedInAt, proposedOutAt: null },
          reason: null,
          actorId: null,
          createdAt,
        },
        {
          id: "test-approve",
          action: "approve",
          oldState: "diajukan",
          newState: "disetujui",
          beforeValues: { checkInAt: null, checkOutAt: null },
          afterValues: { checkInAt: proposedInAt, checkOutAt: null },
          reason: null,
          actorId: null,
          createdAt,
        },
      ],
    },
  };

  const markup = renderToStaticMarkup(
    <AttendanceCorrectionDetail initial={initial} canApprove={false} canManage={false} />,
  );
  expect(markup).toContain("Usulan masuk: 11 Des 2026, 09.00");
  expect(markup).toContain("Usulan pulang: —");
  expect(markup).toContain("Sebelum — masuk: —");
});
