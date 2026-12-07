import { describe, expect, it } from "vitest";
import {
  buildProjectInvitationNotification,
  formatNotificationMessageForDisplay,
  getNotificationMeta,
  getNotificationTargetUrl,
  matchesNotificationCategory,
} from "@/lib/notifications";

describe("notifications helper", () => {
  describe("getNotificationTargetUrl", () => {
    it("routes surat_keluar_approval directly to review page", () => {
      expect(
        getNotificationTargetUrl({
          type: "surat_keluar_approval",
          entitasType: "surat_keluar",
          entitasId: "sk-123",
        }),
      ).toBe("/surat-keluar/review/sk-123");
    });

    it("routes non-approval surat_keluar to list with highlight query (no 404)", () => {
      expect(
        getNotificationTargetUrl({
          type: "surat_keluar_revisi",
          entitasType: "surat_keluar",
          entitasId: "sk-456",
        }),
      ).toBe("/surat-keluar?highlight=sk-456");
    });

    it("routes disposisi to /disposisi?highlight=... (no 404)", () => {
      expect(
        getNotificationTargetUrl({
          type: "disposisi_baru",
          entitasType: "disposisi",
          entitasId: "disp-1",
        }),
      ).toBe("/disposisi?highlight=disp-1");
    });

    it("routes project, surat_masuk, and honorarium_batch to their detail pages", () => {
      expect(
        getNotificationTargetUrl({
          type: "project_invitation",
          entitasType: "project",
          entitasId: "proj-1",
        }),
      ).toBe("/projects/proj-1");

      expect(
        getNotificationTargetUrl({
          type: "surat_masuk_baru",
          entitasType: "surat_masuk",
          entitasId: "sm-1",
        }),
      ).toBe("/surat-masuk/sm-1");

      expect(
        getNotificationTargetUrl({
          type: "honorarium_status",
          entitasType: "honorarium_batch",
          entitasId: "batch-1",
        }),
      ).toBe("/keuangan/honorarium/pengajuan/batch-1");
    });

    it("routes bulk project_list invitation to /projects", () => {
      expect(
        getNotificationTargetUrl({
          type: "project_invitation",
          entitasType: "project_list",
          entitasId: "bulk",
        }),
      ).toBe("/projects");
    });

    it("routes cuti_approval and cuti_status to /cuti with proper tab and highlight", () => {
      expect(
        getNotificationTargetUrl({
          type: "cuti_approval",
          entitasType: "pengajuan_cuti",
          entitasId: "cuti-1",
        }),
      ).toBe("/cuti?tab=approval&highlight=cuti-1");

      expect(
        getNotificationTargetUrl({
          type: "cuti_status",
          entitasType: "pengajuan_cuti",
          entitasId: "cuti-2",
        }),
      ).toBe("/cuti?tab=mine&highlight=cuti-2");
    });

    it("returns null when entity info is missing", () => {
      expect(
        getNotificationTargetUrl({
          type: "system",
          entitasType: null,
          entitasId: null,
        }),
      ).toBeNull();
    });
  });

  describe("formatNotificationMessageForDisplay", () => {
    it("formats legacy project invitation messages with bold actor and project", () => {
      expect(
        formatNotificationMessageForDisplay(
          "Anda diundang ke project Corporate Tax Planning (Sesuai UU HPP) oleh Yulfi Maudina",
        ),
      ).toBe("**Yulfi Maudina** mengundang Anda ke project **Corporate Tax Planning (Sesuai UU HPP)**");
    });

    it("keeps messages that already have bold markup unchanged", () => {
      const msg = "**Yulfi** mengirim disposisi untuk surat **Undangan Rapat**";
      expect(formatNotificationMessageForDisplay(msg)).toBe(msg);
    });
  });

  describe("buildProjectInvitationNotification", () => {
    it("creates a single-project notification linking directly to the project", () => {
      const notif = buildProjectInvitationNotification("Administrator", [
        { id: "proj-1", title: "Seminar EBT" },
      ]);
      expect(notif).toEqual({
        title: "Undangan Project",
        message: "**Administrator** mengundang Anda ke project **Seminar EBT**",
        entitasType: "project",
        entitasId: "proj-1",
      });
    });

    it("summarizes 2 projects into a single notification linking to /projects", () => {
      const notif = buildProjectInvitationNotification("Administrator", [
        { id: "proj-1", title: "Seminar EBT" },
        { id: "proj-2", title: "Brevet AB" },
      ]);
      expect(notif).toEqual({
        title: "Undangan Project",
        message: "**Administrator** mengundang Anda ke **2 project**: **Seminar EBT** dan **Brevet AB**",
        entitasType: "project_list",
        entitasId: "bulk",
      });
    });

    it("summarizes 3+ projects with remaining count", () => {
      const notif = buildProjectInvitationNotification("Administrator", [
        { id: "proj-1", title: "Seminar EBT" },
        { id: "proj-2", title: "Brevet AB" },
        { id: "proj-3", title: "Workshop PSAK" },
        { id: "proj-4", title: "Lokakarya Pajak" },
      ]);
      expect(notif).toEqual({
        title: "Undangan Project",
        message:
          "**Administrator** mengundang Anda ke **4 project**: **Seminar EBT**, **Brevet AB**, dan 2 lainnya",
        entitasType: "project_list",
        entitasId: "bulk",
      });
    });
  });

  describe("categories and metadata", () => {
    it("marks approval, revisi, deadline, disposisi, and mention as actionRequired", () => {
      expect(matchesNotificationCategory({ type: "surat_keluar_approval" }, "action_required")).toBe(true);
      expect(matchesNotificationCategory({ type: "disposisi_deadline" }, "action_required")).toBe(true);
      expect(matchesNotificationCategory({ type: "project_invitation" }, "action_required")).toBe(false);
      expect(matchesNotificationCategory({ type: "project_invitation" }, "project")).toBe(true);
      expect(getNotificationMeta("disposisi_deadline").priority).toBe("urgent");
    });
  });
});
