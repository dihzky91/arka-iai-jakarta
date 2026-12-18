import { describe, expect, it } from "vitest";
import { DEFAULT_ROLE_CAPABILITIES } from "@/lib/rbac/capabilities";
import {
  resolveDashboardQuickActions,
  resolvePersuratanQuickActions,
  resolveUjianQuickActions,
} from "@/lib/dashboard-quick-actions";

describe("DV-01 — Quick Actions individual capability gates (DSH-07 / AC-08 / AC-09)", () => {
  it("never exposes mutation shortcuts to viewer who only has :view capabilities", () => {
    const viewerActions = resolveDashboardQuickActions({
      capabilities: DEFAULT_ROLE_CAPABILITIES.viewer,
      isSuperAdmin: false,
    });
    const ids = viewerActions.map((a) => a.id);

    expect(ids).not.toContain("catat_surat_masuk");
    expect(ids).not.toContain("buat_surat_keluar");
    expect(ids).not.toContain("ajukan_cuti");
    expect(ids).not.toContain("approval_cuti");
    expect(ids).not.toContain("kelola_kegiatan");
    expect(ids).not.toContain("proses_honorarium");

    // Viewer vẫn dapat membuka modul view-only yang diizinkan secara eksplisit
    expect(ids).toContain("cek_absensi");
    expect(ids).toContain("buka_disposisi");
    expect(ids).toContain("kelola_projects");
  });

  it("shows Ajukan Cuti & Absensi for regular staff even without cuti:approve or saldo_cuti:view_all", () => {
    const staffActions = resolveDashboardQuickActions({
      capabilities: DEFAULT_ROLE_CAPABILITIES.staff,
      isSuperAdmin: false,
    });
    const ids = staffActions.map((a) => a.id);

    expect(ids).toContain("cek_absensi");
    expect(ids).toContain("ajukan_cuti");
    expect(ids).not.toContain("approval_cuti");
    expect(ids).toContain("catat_surat_masuk");
    expect(ids).toContain("buat_surat_keluar");
    expect(ids).toContain("kelola_kegiatan");
    expect(ids).toContain("ajukan_honorarium");
    expect(ids).not.toContain("proses_honorarium");
  });

  it("shows Persetujuan Cuti (not Ajukan Cuti or Catat Surat Masuk) for default pejabat", () => {
    const pejabatActions = resolveDashboardQuickActions({
      capabilities: DEFAULT_ROLE_CAPABILITIES.pejabat,
      isSuperAdmin: false,
    });
    const ids = pejabatActions.map((a) => a.id);

    expect(ids).toContain("approval_cuti");
    expect(ids).not.toContain("ajukan_cuti");
    expect(ids).not.toContain("catat_surat_masuk");
    expect(ids).toContain("buat_surat_keluar");
    expect(ids).toContain("buka_disposisi");
  });

  it("deduplicates ajukan_honorarium when user already has proses_honorarium", () => {
    const financeActions = resolveDashboardQuickActions({
      capabilities: ["keuangan:process", "honorarium:submit"],
      isSuperAdmin: false,
    });
    const ids = financeActions.map((a) => a.id);

    expect(ids).toContain("proses_honorarium");
    expect(ids).not.toContain("ajukan_honorarium");
  });

  it("hides cek_absensi when user attendance account is inactive", () => {
    const actions = resolveDashboardQuickActions({
      capabilities: ["absensi:view"],
      isSuperAdmin: false,
      hasActiveAttendance: false,
    });
    expect(actions.map((a) => a.id)).not.toContain("cek_absensi");
  });

  it("gates Persuratan tab and Ujian tab quick actions by individual action capabilities", () => {
    const persuratanReadOnly = resolvePersuratanQuickActions({
      capabilities: ["surat_masuk:view", "surat_keluar:view"],
      isSuperAdmin: false,
    });
    expect(persuratanReadOnly).toHaveLength(0);

    const persuratanPartial = resolvePersuratanQuickActions({
      capabilities: ["surat_masuk:create", "nomor_surat:generate"],
      isSuperAdmin: false,
    });
    expect(persuratanPartial.map((a) => a.id)).toEqual([
      "catat_surat_masuk",
      "generate_nomor_surat",
    ]);

    const ujianReadOnly = resolveUjianQuickActions({
      capabilities: ["jadwal_ujian:view"],
      isSuperAdmin: false,
    });
    expect(ujianReadOnly.map((a) => a.id)).toEqual(["kelola_jadwal_ujian"]);
  });
});
