"use client";

import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import type { ProgramRow, ClassTypeRow, GlobalHolidayRow } from "./MasterDataTypes";
import { MasterDataProgramsTab } from "./MasterDataProgramsTab";
import { MasterDataClassTypesTab } from "./MasterDataClassTypesTab";
import { MasterDataCurriculumTab } from "./MasterDataCurriculumTab";
import { MasterDataHolidaysTab } from "./MasterDataHolidaysTab";
import { KelasManager } from "@/components/jadwal-ujian/KelasManager";
import { MateriManager } from "@/components/jadwal-ujian/MateriManager";
import { JadwalUjianPengaturan } from "@/components/jadwal-ujian/JadwalUjianPengaturan";
import type { KelasRow } from "@/server/actions/jadwal-ujian/kelas";
import type { MateriRow } from "@/server/actions/jadwal-ujian/materi";
import type { ConfigRow } from "@/server/actions/jadwal-ujian/config";

interface MasterDataTabsProps {
  programs: ProgramRow[];
  classTypes: ClassTypeRow[];
  holidays: GlobalHolidayRow[];
  canManage: boolean;
  materiList?: MateriRow[] | null;
  kelasUjianList?: KelasRow[] | null;
  konfigUjianList?: ConfigRow[] | null;
  programOptions?: string[];
  tipeOptions?: string[];
  modeOptions?: string[];
  canManageUjian?: boolean;
  defaultTab?: string;
}

const BASE_TABS = ["programs", "class-types", "curriculum", "holidays"];

export function MasterDataTabs({
  programs,
  classTypes,
  holidays,
  canManage,
  materiList,
  kelasUjianList,
  konfigUjianList,
  programOptions = [],
  tipeOptions = [],
  modeOptions = [],
  canManageUjian = false,
  defaultTab,
}: MasterDataTabsProps) {
  const allowedTabs = [
    ...BASE_TABS,
    ...(materiList ? ["materi-ujian"] : []),
    ...(kelasUjianList ? ["kelas-ujian"] : []),
    ...(konfigUjianList ? ["pengaturan-ujian"] : []),
  ];
  const initialTab =
    defaultTab && allowedTabs.includes(defaultTab) ? defaultTab : "programs";

  return (
    <Tabs defaultValue={initialTab} className="w-full">
      <TabsList>
        <TabsTrigger value="programs">Program</TabsTrigger>
        <TabsTrigger value="class-types">Tipe Kelas</TabsTrigger>
        <TabsTrigger value="curriculum">Kurikulum</TabsTrigger>
        <TabsTrigger value="holidays">Libur Global</TabsTrigger>
        {materiList && <TabsTrigger value="materi-ujian">Materi Ujian</TabsTrigger>}
        {kelasUjianList && (
          <TabsTrigger value="kelas-ujian">Kelas Ujian (Legacy)</TabsTrigger>
        )}
        {konfigUjianList && (
          <TabsTrigger value="pengaturan-ujian">Pengaturan Ujian</TabsTrigger>
        )}
      </TabsList>

      <TabsContent value="programs" className="space-y-4">
        <MasterDataProgramsTab programs={programs} canManage={canManage} />
      </TabsContent>

      <TabsContent value="class-types" className="space-y-4">
        <MasterDataClassTypesTab classTypes={classTypes} canManage={canManage} />
      </TabsContent>

      <TabsContent value="curriculum" className="space-y-4">
        <MasterDataCurriculumTab programs={programs} canManage={canManage} />
      </TabsContent>

      <TabsContent value="holidays" className="space-y-4">
        <MasterDataHolidaysTab holidays={holidays} canManage={canManage} />
      </TabsContent>

      {materiList && (
        <TabsContent value="materi-ujian" className="space-y-4">
          <MateriManager
            initialData={materiList}
            canManage={canManageUjian}
            programOptions={programOptions}
          />
        </TabsContent>
      )}

      {kelasUjianList && (
        <TabsContent value="kelas-ujian" className="space-y-4">
          <KelasManager
            initialData={kelasUjianList}
            canManage={canManageUjian}
            programOptions={programOptions}
            tipeOptions={tipeOptions}
            modeOptions={modeOptions}
          />
        </TabsContent>
      )}

      {konfigUjianList && (
        <TabsContent value="pengaturan-ujian" className="space-y-4">
          <JadwalUjianPengaturan rows={konfigUjianList} />
        </TabsContent>
      )}
    </Tabs>
  );
}
