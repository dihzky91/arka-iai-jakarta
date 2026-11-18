import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { MasterDataTabs } from "@/components/jadwal-otomatis/MasterDataTabs";
import { listAllPrograms } from "@/server/actions/jadwal-otomatis/programs";
import { listAllClassTypes } from "@/server/actions/jadwal-otomatis/classTypes";
import { listGlobalHolidays } from "@/server/actions/jadwal-otomatis/holidays";
import {
  getAllKonfig,
  listKonfig,
  type ConfigRow,
} from "@/server/actions/jadwal-ujian/config";
import { listKelas, type KelasRow } from "@/server/actions/jadwal-ujian/kelas";
import { listMateri, type MateriRow } from "@/server/actions/jadwal-ujian/materi";
import { getCurrentUserAccess } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Master Data | Program & Ujian | ARKA",
};

export default async function Page({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const access = await getCurrentUserAccess();
  const isSuperAdmin = Boolean(access?.isSuperAdmin);
  const capabilities = new Set(access?.capabilities ?? []);

  const canManage =
    isSuperAdmin || capabilities.has("jadwal_pelatihan:manage");
  const canViewUjian =
    isSuperAdmin || capabilities.has("jadwal_ujian:view");
  const canManageUjian =
    isSuperAdmin || capabilities.has("jadwal_ujian:manage");
  const canConfigureUjian =
    isSuperAdmin || capabilities.has("jadwal_ujian:configure");

  const [programList, classTypeList, holidayList] = await Promise.all([
    listAllPrograms(),
    listAllClassTypes(),
    listGlobalHolidays(),
  ]);

  let materiList: MateriRow[] | null = null;
  let kelasUjianList: KelasRow[] | null = null;
  let programOptions: string[] = [];
  let tipeOptions: string[] = [];
  let modeOptions: string[] = [];

  if (canViewUjian) {
    const [materi, kelas, konfig] = await Promise.all([
      listMateri(),
      listKelas(),
      getAllKonfig(),
    ]);
    materiList = materi;
    kelasUjianList = kelas;
    programOptions = konfig.program;
    tipeOptions = konfig.tipe;
    modeOptions = konfig.mode;
  }

  let konfigUjianList: ConfigRow[] | null = null;
  if (canConfigureUjian) {
    konfigUjianList = await listKonfig();
  }

  return (
    <PageWrapper
      title="Master Data"
      description="Kelola program, tipe kelas, kurikulum, libur global, materi ujian, dan data legacy ujian."
    >
      <MasterDataTabs
        programs={programList}
        classTypes={classTypeList}
        holidays={holidayList}
        canManage={canManage}
        materiList={materiList}
        kelasUjianList={kelasUjianList}
        konfigUjianList={konfigUjianList}
        programOptions={programOptions}
        tipeOptions={tipeOptions}
        modeOptions={modeOptions}
        canManageUjian={canManageUjian}
        defaultTab={params.tab}
      />
    </PageWrapper>
  );
}
