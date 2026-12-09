import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ db: {} }));

import {
  resolveCutiApprovalRule,
  type CutiApproverOption,
} from "@/server/lib/cuti-approvers";

const eligible: CutiApproverOption[] = [
  {
    id: "mgr-1",
    namaLengkap: "Budi Manajer",
    jabatan: "Kepala Divisi",
    divisiNama: "Operasional",
  },
  {
    id: "dir-1",
    namaLengkap: "Siti Direktur",
    jabatan: "Direktur Eksekutif",
    divisiNama: "Pimpinan",
  },
  {
    id: "adm-1",
    namaLengkap: "Adi Admin",
    jabatan: "Super Admin",
    divisiNama: "IT",
  },
];

describe("resolveCutiApprovalRule", () => {
  it("keeps 1-step flow when jumlahTahapApproval is 1 even if defaultApproverTahap2Id is set", () => {
    const rule = resolveCutiApprovalRule({
      requesterId: "staff-1",
      jumlahTahapApproval: 1,
      labelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur",
      defaultApproverTahap2Id: "dir-1",
      eligibleApprovers: eligible,
    });

    expect(rule).toEqual({
      effectiveTotalSteps: 1,
      effectiveLabelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur",
      lockedApproverStep2: null,
      isSelfLockedApprover2: false,
    });
  });

  it("keeps 2-step unlocked when defaultApproverTahap2Id is null", () => {
    const rule = resolveCutiApprovalRule({
      requesterId: "staff-1",
      jumlahTahapApproval: 2,
      labelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur",
      defaultApproverTahap2Id: null,
      eligibleApprovers: eligible,
    });

    expect(rule).toEqual({
      effectiveTotalSteps: 2,
      effectiveLabelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur",
      lockedApproverStep2: null,
      isSelfLockedApprover2: false,
    });
  });

  it("locks step 2 to Director for regular employee", () => {
    const rule = resolveCutiApprovalRule({
      requesterId: "staff-1",
      jumlahTahapApproval: 2,
      labelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur Eksekutif",
      defaultApproverTahap2Id: "dir-1",
      eligibleApprovers: eligible,
    });

    expect(rule.effectiveTotalSteps).toBe(2);
    expect(rule.effectiveLabelTahap1).toBe("Atasan Langsung");
    expect(rule.isSelfLockedApprover2).toBe(false);
    expect(rule.lockedApproverStep2?.id).toBe("dir-1");
  });

  it("auto-downgrades to 1-step (Opsi A) when locked step-2 approver requests leave", () => {
    const rule = resolveCutiApprovalRule({
      requesterId: "dir-1",
      jumlahTahapApproval: 2,
      labelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur Eksekutif",
      defaultApproverTahap2Id: "dir-1",
      eligibleApprovers: eligible.filter((u) => u.id !== "dir-1"),
    });

    expect(rule).toEqual({
      effectiveTotalSteps: 1,
      effectiveLabelTahap1: "Persetujuan",
      labelTahap2: "Direktur Eksekutif",
      lockedApproverStep2: null,
      isSelfLockedApprover2: true,
    });
  });

  it("gracefully unlocks step 2 if configured user is no longer active/eligible", () => {
    const rule = resolveCutiApprovalRule({
      requesterId: "staff-1",
      jumlahTahapApproval: 2,
      labelTahap1: "Atasan Langsung",
      labelTahap2: "Direktur Eksekutif",
      defaultApproverTahap2Id: "inactive-dir",
      eligibleApprovers: eligible,
    });

    expect(rule.effectiveTotalSteps).toBe(2);
    expect(rule.lockedApproverStep2).toBeNull();
    expect(rule.isSelfLockedApprover2).toBe(false);
  });
});
