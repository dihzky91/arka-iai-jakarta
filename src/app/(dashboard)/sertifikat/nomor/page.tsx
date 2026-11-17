import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { BatchTable } from "@/components/sertifikat/BatchTable";
import {
  listBatches,
  getCertDashboardStats,
  listStaffWhatsappTargets,
} from "@/server/actions/sertifikat/nomor/batches";
import { listCertificatePrograms } from "@/server/actions/sertifikat/nomor/programs";
import {
  getSerialConfig,
  listCertificateClassTypes,
} from "@/server/actions/sertifikat/nomor/classTypes";
import { SerialConfigDialog } from "@/components/sertifikat/SerialConfigDialog";
import { Hash, Layers, CheckCircle2, Gauge } from "lucide-react";

export const metadata: Metadata = {
  title: "Penomoran Sertifikat | ARKA",
  description:
    "Kelola batch penomoran sertifikat formal Brevet AB, Brevet C, BFA, dan program lainnya.",
};

export default async function Page() {
  const [batches, programs, classTypes, stats, serialInfo, staffTargets] = await Promise.all([
    listBatches(),
    listCertificatePrograms(),
    listCertificateClassTypes(),
    getCertDashboardStats(),
    getSerialConfig().catch(() => null),
    listStaffWhatsappTargets().catch(() => []),
  ]);

  return (
    <PageWrapper
      title="Penomoran Sertifikat"
      description="Generate dan kelola batch nomor sertifikat formal dengan sistem serial berkesinambungan."
    >
      {/* Stats row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm flex items-center gap-4">
          <div className="rounded-lg bg-primary/10 p-2.5">
            <Layers className="h-5 w-5 text-primary" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total Batch</p>
            <p className="text-2xl font-semibold">{stats.totalBatches}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm flex items-center gap-4">
          <div className="rounded-lg bg-green-500/10 p-2.5">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Batch Aktif</p>
            <p className="text-2xl font-semibold">{stats.activeBatches}</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm flex items-center gap-4">
          <div className="rounded-lg bg-blue-500/10 p-2.5">
            <Hash className="h-5 w-5 text-blue-600" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total Sertifikat</p>
            <p className="text-2xl font-semibold">
              {stats.totalCertificates.toLocaleString("id-ID")}
            </p>
          </div>
        </div>
        {serialInfo ? (
          <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="rounded-lg bg-amber-500/10 p-2.5 shrink-0">
                <Gauge className="h-5 w-5 text-amber-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Serial Global</p>
                <p className="text-2xl font-semibold font-mono">
                  {serialInfo.lastSerialNumber}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  Berikutnya: #{serialInfo.lastSerialNumber + 1}
                </p>
              </div>
            </div>
            <SerialConfigDialog
              lastSerialNumber={serialInfo.lastSerialNumber}
              maxUsedSerial={serialInfo.maxUsedSerial}
              triggerLabel="Atur"
            />
          </div>
        ) : null}
      </div>

      <BatchTable
        initialBatches={batches}
        programs={programs}
        classTypes={classTypes}
        staffTargets={staffTargets}
        canDelete={Boolean(serialInfo)}
      />
    </PageWrapper>
  );
}
