import type { Metadata } from "next";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { UjianTable } from "@/components/jadwal-ujian/UjianTable";
import { getCurrentUserAccess, requirePermission } from "@/server/actions/auth";
import { listUjian } from "@/server/actions/jadwal-ujian/ujian";
import { listKelas } from "@/server/actions/jadwal-ujian/kelas";
import { listPengawas } from "@/server/actions/jadwal-ujian/pengawas";
import { listMateri } from "@/server/actions/jadwal-ujian/materi";
import { getAllKonfig } from "@/server/actions/jadwal-ujian/config";
import { getSystemSettings } from "@/server/actions/systemSettings";
import { getAnnouncedScheduleClassIds } from "@/server/actions/announcements";

export const metadata: Metadata = {
  title: "Jadwal Ujian | ARKA",
};

export default async function Page() {
  const sessionAccess = await requirePermission("jadwalUjian", "view").catch((error: unknown) => {
    if (error instanceof Error && error.message === "Forbidden") return null;
    throw error;
  });
  if (!sessionAccess) return <AccessDenied />;
  // getSession() and getSystemSettings() use React cache() so they
  // deduplicate with the layout calls within the same request.
  const [
    access,
    ujianResult,
    kelasList,
    pengawasList,
    materiList,
    konfig,
    systemSettings,
    announcedKelasIds,
  ] = await Promise.all([
    getCurrentUserAccess(),
    listUjian(),
    listKelas(),
    listPengawas(),
    listMateri(),
    getAllKonfig(),
    getSystemSettings(),
    getAnnouncedScheduleClassIds(),
  ]);

  const canManage =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_ujian:manage"));
  const canExport =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_ujian:export"));

  return (
    <PageWrapper
      title="Jadwal Ujian"
      description="Daftar seluruh jadwal ujian, penugasan pengawas, dan status konflik."
    >
      <UjianTable
        initialData={ujianResult.rows}
        kelasList={kelasList.map((k) => ({
          id: k.id,
          namaKelas: k.namaKelas,
          program: k.program,
          jumlahUjian: k.jumlahUjian,
        }))}
        pengawasList={pengawasList.map((p) => ({
          id: p.id,
          nama: p.nama,
          jumlahTugas: p.jumlahTugas,
        }))}
        materiList={materiList.map((m) => ({
          id: m.id,
          nama: m.nama,
          program: m.program,
        }))}
        canManage={canManage}
        canExport={canExport}
        announcedKelasIds={announcedKelasIds}
        programOptions={konfig.program}
        systemIdentity={{
          namaSistem: systemSettings.namaSistem,
          logoUrl: systemSettings.logoUrl,
        }}
      />
    </PageWrapper>
  );
}
