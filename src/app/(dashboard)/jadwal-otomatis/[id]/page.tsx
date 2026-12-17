import { CoursePauseNotice } from "@/components/jadwal-otomatis/CoursePauseNotice";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JadwalDetail } from "@/components/jadwal-otomatis/JadwalDetail";
import { PesertaDanNilaiTab } from "@/components/jadwal-otomatis/PesertaDanNilaiTab";
import { KelasUjianTab } from "@/components/jadwal-otomatis/KelasUjianTab";
import { KelasHonorariumTab } from "@/components/jadwal-otomatis/KelasHonorariumTab";
import { KelasTimelineTab } from "@/components/jadwal-otomatis/KelasTimelineTab";
import { KelasLogTab } from "@/components/jadwal-otomatis/KelasLogTab";
import {
  getKelasOtomatisDetail,
  getLatestHonorariumWhatsappSnapshotByKelas,
  getSessionsByKelas,
} from "@/server/actions/jadwal-otomatis/kelasOtomatis";
import { getAssignmentsByKelas } from "@/server/actions/jadwal-otomatis/assignments";
import { listInstructors } from "@/server/actions/jadwal-otomatis/instructors";
import { getMateriBlocksByProgram } from "@/server/actions/jadwal-otomatis/expertise";
import {
  getKelasUjianByPelatihan,
  getUjianByKelasPelatihan,
} from "@/server/actions/jadwal-otomatis/integrasi";
import {
  listWhatsappMessageLogsByKelas,
  listWhatsappTemplatesForClassActions,
} from "@/server/actions/jadwal-otomatis/whatsapp";
import { getSessionHonorariumStatuses } from "@/server/actions/jadwal-otomatis/honorarium";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getSystemSettings } from "@/server/actions/systemSettings";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const kelas = await getKelasOtomatisDetail(id);
  if (!kelas) return { title: "Kelas Tidak Ditemukan" };
  return {
    title: `${kelas.namaKelas} | Kelas & Sesi | ARKA`,
  };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const kelas = await getKelasOtomatisDetail(id);

  if (!kelas) notFound();

  const access = await getCurrentUserAccess();
  const isSuperAdmin = Boolean(access?.isSuperAdmin);
  const capabilities = new Set(access?.capabilities ?? []);
  const canManage =
    isSuperAdmin || capabilities.has("jadwal_pelatihan:manage");
  const canViewUjian =
    isSuperAdmin || capabilities.has("jadwal_ujian:view");

  const [
    sessions,
    assignments,
    instructors,
    materiBlocks,
    linkedKelasUjian,
    honorariumSnapshot,
    whatsappTemplates,
    whatsappLogs,
    systemSettings,
  ] = await Promise.all([
    getSessionsByKelas(id),
    getAssignmentsByKelas(id),
    listInstructors(),
    getMateriBlocksByProgram(kelas.programId),
    getKelasUjianByPelatihan(id),
    getLatestHonorariumWhatsappSnapshotByKelas(id),
    listWhatsappTemplatesForClassActions(),
    listWhatsappMessageLogsByKelas(id, 30),
    getSystemSettings(),
  ]);

  const examData = canViewUjian
    ? await getUjianByKelasPelatihan(id)
    : { kelasUjianId: null, rows: [] };

  const whatsappBotEnabled = systemSettings.whatsappBotEnabled;
  const examSessionCount = sessions.filter((s) => s.isExamDay).length;
  const hasExamSessions = examSessionCount > 0;
  const unscheduledExamSessions = Math.max(
    0,
    examSessionCount - examData.rows.length,
  );

  const sessionHonorariumStatuses = await getSessionHonorariumStatuses(
    sessions.map((s) => s.id),
  );

  const kelasProp = {
    ...kelas,
    programName: kelas.programName ?? "",
    programCode: kelas.programCode ?? "",
    classTypeName: kelas.classTypeName ?? "",
    mode: kelas.mode ?? "offline",
  };

  return (
    <PageWrapper
      title={kelas.namaKelas}
      description="Detail lengkap kelas pelatihan, ujian, peserta, dan honorarium."
    >
      <div className="mb-5">
        <Button asChild variant="outline" size="sm">
          <Link href="/jadwal-otomatis">
            <ChevronLeft className="h-4 w-4 mr-1" />
            Kembali ke Daftar Kelas
          </Link>
        </Button>
      </div>
      <CoursePauseNotice kelasId={id}/>
      <Tabs defaultValue="ringkasan" className="w-full">
        <TabsList className="mb-4 h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
          <TabsTrigger value="sesi">Sesi</TabsTrigger>
          <TabsTrigger value="instruktur">Instruktur</TabsTrigger>
          <TabsTrigger value="peserta">Peserta &amp; Nilai</TabsTrigger>
          <TabsTrigger value="ujian">Ujian &amp; Kesiapan</TabsTrigger>
          <TabsTrigger value="honorarium">Honorarium</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="log">Log</TabsTrigger>
        </TabsList>

        <TabsContent value="ringkasan">
          <JadwalDetail
            kelas={kelasProp}
            sessions={sessions}
            assignments={assignments}
            instructors={instructors}
            materiBlocks={materiBlocks}
            canManage={canManage}
            mode="informasi"
            honorariumSnapshot={honorariumSnapshot}
            whatsappTemplates={whatsappTemplates}
            whatsappLogs={whatsappLogs}
            whatsappBotEnabled={whatsappBotEnabled}
          />
        </TabsContent>

        <TabsContent value="sesi">
          <JadwalDetail
            kelas={kelasProp}
            sessions={sessions}
            assignments={assignments}
            instructors={instructors}
            materiBlocks={materiBlocks}
            canManage={canManage}
            mode="jadwal"
            honorariumSnapshot={honorariumSnapshot}
            whatsappTemplates={whatsappTemplates}
            whatsappLogs={whatsappLogs}
            whatsappBotEnabled={whatsappBotEnabled}
            sessionHonorariumStatuses={sessionHonorariumStatuses}
          />
        </TabsContent>

        <TabsContent value="instruktur">
          <JadwalDetail
            kelas={kelasProp}
            sessions={sessions}
            assignments={assignments}
            instructors={instructors}
            materiBlocks={materiBlocks}
            canManage={canManage}
            mode="instruktur"
            honorariumSnapshot={honorariumSnapshot}
            whatsappTemplates={whatsappTemplates}
            whatsappLogs={whatsappLogs}
            whatsappBotEnabled={whatsappBotEnabled}
          />
        </TabsContent>

        <TabsContent value="peserta">
          <PesertaDanNilaiTab kelasId={id} canManage={canManage} />
        </TabsContent>

        <TabsContent value="ujian">
          <KelasUjianTab
            kelasId={id}
            canManage={canManage}
            canViewUjian={canViewUjian}
            linkedKelasUjian={linkedKelasUjian}
            hasExamSessions={hasExamSessions}
            unscheduledExamSessions={unscheduledExamSessions}
            examRows={examData.rows}
          />
        </TabsContent>

        <TabsContent value="honorarium">
          <KelasHonorariumTab
            snapshot={honorariumSnapshot}
            sessionStatuses={sessionHonorariumStatuses}
          />
        </TabsContent>

        <TabsContent value="timeline">
          <KelasTimelineTab sessions={sessions} examRows={examData.rows} />
        </TabsContent>

        <TabsContent value="log">
          <KelasLogTab logs={whatsappLogs} />
        </TabsContent>
      </Tabs>
    </PageWrapper>
  );
}
