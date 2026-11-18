import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { HonorariumBatchDetail } from "@/components/jadwal-otomatis/HonorariumBatchDetail";
import { Button } from "@/components/ui/button";
import { getCurrentUserAccess } from "@/server/actions/auth";
import {
  getHonorariumBatchDetail,
  listHonorariumDeductions,
  listHonorariumPaymentProofs,
} from "@/server/actions/jadwal-otomatis/honorarium";
import { getSystemSettings } from "@/server/actions/systemSettings";

export const metadata: Metadata = {
  title: "Detail Pengajuan Honorarium | Keuangan | ARKA",
};

type PageProps = {
  params: Promise<{ batchId: string }>;
};

export default async function Page({ params }: PageProps) {
  const { batchId } = await params;

  const [detail, deductions, paymentProofs, access, systemSettings] =
    await Promise.all([
      getHonorariumBatchDetail(batchId),
      listHonorariumDeductions(batchId),
      listHonorariumPaymentProofs(batchId),
      getCurrentUserAccess(),
      getSystemSettings(),
    ]);

  if (!detail) notFound();

  const isSuperAdmin = access?.isSuperAdmin === true;
  const capabilities = new Set(access?.capabilities ?? []);
  const canManage =
    isSuperAdmin ||
    capabilities.has("honorarium:submit") ||
    capabilities.has("jadwal_pelatihan:manage");
  const canProcess =
    isSuperAdmin ||
    capabilities.has("honorarium:verify") ||
    capabilities.has("keuangan:process");
  const canPay =
    isSuperAdmin ||
    capabilities.has("honorarium:pay") ||
    capabilities.has("keuangan:pay");

  return (
    <PageWrapper
      title={`Pengajuan ${detail.batch.documentNumber}`}
      description={`Periode ${detail.batch.periodStart} s.d. ${detail.batch.periodEnd}`}
    >
      <div className="mb-5">
        <Button asChild variant="outline" size="sm">
          <Link href="/keuangan/honorarium/pengajuan">
            <ChevronLeft className="h-4 w-4 mr-1" />
            Kembali ke Pengajuan
          </Link>
        </Button>
      </div>

      <HonorariumBatchDetail
        initialData={detail}
        initialDeductions={deductions}
        initialPaymentProofs={paymentProofs}
        canManage={canManage}
        isAdmin={isSuperAdmin}
        canProcess={canProcess}
        canPay={canPay}
        systemIdentity={{
          namaSistem: systemSettings.namaSistem,
          logoUrl: systemSettings.logoUrl,
        }}
      />
    </PageWrapper>
  );
}
