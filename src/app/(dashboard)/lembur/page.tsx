import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { LemburManager } from "@/components/lembur/LemburManager";
import { requireSession } from "@/server/actions/auth";
import {
  getLemburSummary,
  listPengajuanLembur,
} from "@/server/actions/lembur";
import {
  getPenugasanPicConfig,
  listPengajuanPenugasan,
} from "@/server/actions/penugasan";

export const metadata: Metadata = {
  title: "Penugasan | ARKA",
};

export default async function Page() {
  const session = await requireSession();
  const [lemburRes, summary, penugasanRes, picConfig] = await Promise.all([
    listPengajuanLembur({ scope: "all" }),
    getLemburSummary(),
    listPengajuanPenugasan(),
    getPenugasanPicConfig(),
  ]);

  return (
    <PageWrapper
      title="Penugasan"
      description="Ajukan lembur maupun penugasan (pengawas ujian, admin jaga, dan kegiatan lainnya), verifikasi PIC, serta rekap bulanan HRD."
    >
      <LemburManager
        currentUserId={session.user.id}
        currentUserName={session.user.name}
        initialRows={lemburRes.rows}
        initialIsApprover={lemburRes.isApprover}
        initialSummary={summary}
        initialPenugasanRows={penugasanRes.rows}
        initialIsPic={penugasanRes.isPic}
        initialIsSuperAdmin={penugasanRes.isSuperAdmin}
        initialPic={picConfig.pic}
        orgMeta={picConfig.org}
      />
    </PageWrapper>
  );
}
