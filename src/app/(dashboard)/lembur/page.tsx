import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { LemburManager } from "@/components/lembur/LemburManager";
import { requireSession } from "@/server/actions/auth";
import {
  getLemburSummary,
  listPengajuanLembur,
} from "@/server/actions/lembur";

export const metadata: Metadata = {
  title: "Pengajuan Lembur | ARKA",
};

export default async function Page() {
  const session = await requireSession();
  const [{ rows, isApprover }, summary] = await Promise.all([
    listPengajuanLembur({ scope: "all" }),
    getLemburSummary(),
  ]);

  return (
    <PageWrapper
      title="Pengajuan Lembur"
      description="Ajukan jam lembur, proses persetujuan, dan rekap lembur bulanan."
    >
      <LemburManager
        currentUserId={session.user.id}
        initialRows={rows}
        initialIsApprover={isApprover}
        initialSummary={summary}
      />
    </PageWrapper>
  );
}
