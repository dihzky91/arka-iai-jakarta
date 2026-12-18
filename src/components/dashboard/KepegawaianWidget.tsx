import Link from "next/link";
import {
  ArrowRight,
  Clock,
  CalendarOff,
  UserCheck,
  AlertTriangle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { formatTanggalPendek } from "@/lib/utils";
import type {
  KepegawaianMetrics,
  PendingCutiItem,
} from "@/server/actions/statistics";

interface KepegawaianWidgetProps {
  metrics: KepegawaianMetrics;
  pendingCuti: PendingCutiItem[] | null;
}

const JENIS_CUTI_LABELS: Record<string, string> = {
  tahunan: "Cuti Tahunan",
  kompensasi: "Cuti Kompensasi",
  sakit: "Sakit",
  melahirkan: "Melahirkan",
  menikah: "Menikah",
  kematian: "Kematian",
  lainnya: "Lainnya",
};

function buildPersonalAttendanceHint(metrics: KepegawaianMetrics): string {
  if (metrics.absensiDinasLuarHariIni > 0) return "Pribadi · Dinas luar tercatat";
  if (metrics.absensiTerlambatHariIni > 0) return "Pribadi · Hadir (terlambat)";
  if (metrics.absensiHadirTepatWaktuHariIni > 0) return "Pribadi · Hadir tepat waktu";
  return "Pribadi · Belum tercatat hadir hari ini";
}

function buildAllAttendanceHint(metrics: KepegawaianMetrics): string {
  const parts: string[] = [
    `${metrics.absensiHadirTepatWaktuHariIni} tepat waktu`,
  ];
  if (metrics.absensiTerlambatHariIni > 0) {
    parts.push(`${metrics.absensiTerlambatHariIni} terlambat`);
  }
  if (metrics.absensiDinasLuarHariIni > 0) {
    parts.push(`${metrics.absensiDinasLuarHariIni} dinas luar`);
  }
  return `Seluruh pegawai · ${parts.join(", ")}`;
}

export function KepegawaianWidget({
  metrics,
  pendingCuti,
}: KepegawaianWidgetProps) {
  const isAllAttendance = metrics.attendanceScope === "all";
  const hasAttendance = metrics.attendanceScope !== null;
  const isApprovalCuti = metrics.cutiScope === "approval";
  const isOwnCuti = metrics.cutiScope === "mine";
  const pendingItems = pendingCuti ?? [];

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {hasAttendance && (
          <>
            <MetricCard
              label={isAllAttendance ? "Hadir Hari Ini" : "Kehadiran Saya"}
              value={
                isAllAttendance
                  ? String(metrics.absensiHadirHariIni)
                  : metrics.absensiHadirHariIni > 0
                    ? "Hadir"
                    : "Belum"
              }
              hint={
                isAllAttendance
                  ? buildAllAttendanceHint(metrics)
                  : buildPersonalAttendanceHint(metrics)
              }
              href="/absensi"
              icon={UserCheck}
              tone="emerald"
            />
            <MetricCard
              label={
                isAllAttendance
                  ? "Terlambat Hari Ini"
                  : "Terlambat (Pribadi)"
              }
              value={String(metrics.absensiTerlambatHariIni)}
              hint={
                isAllAttendance
                  ? "Seluruh pegawai · perlu tindak lanjut"
                  : "Status keterlambatan saya hari ini"
              }
              href="/absensi"
              icon={Clock}
              tone="amber"
            />
            <MetricCard
              label={isAllAttendance ? "Alpha Hari Ini" : "Alpha (Pribadi)"}
              value={String(metrics.absensiAlphaHariIni)}
              hint={
                isAllAttendance
                  ? "Seluruh pegawai · tanpa keterangan"
                  : "Catatan alpha saya hari ini"
              }
              href="/absensi"
              icon={AlertTriangle}
              tone="red"
            />
          </>
        )}

        {isApprovalCuti ? (
          <MetricCard
            label="Cuti Menunggu Approval"
            value={String(metrics.cutiMenungguApproval)}
            hint={`Antrean persetujuan · ${metrics.cutiDisetujuiBulanIni} disetujui bulan ini`}
            href="/cuti?tab=approval"
            icon={CalendarOff}
            tone="blue"
          />
        ) : isOwnCuti ? (
          <MetricCard
            label="Pengajuan Cuti Saya"
            value={String(metrics.ownCutiMenunggu ?? 0)}
            hint={`Menunggu proses · ${metrics.ownCutiDisetujuiBulanIni ?? 0} disetujui bulan ini${
              metrics.ownSisaCutiTahunan !== null
                ? ` · Sisa ${metrics.ownSisaCutiTahunan} hari`
                : ""
            }`}
            href="/cuti"
            icon={CalendarOff}
            tone="blue"
          />
        ) : metrics.saldoCutiScope !== null ? (
          <MetricCard
            label="Saldo Cuti Tahunan Saya"
            value={
              metrics.ownSisaCutiTahunan !== null
                ? `${metrics.ownSisaCutiTahunan} hari`
                : "—"
            }
            hint={
              metrics.saldoCutiScope === "all"
                ? "Pribadi · Buka Kelola Saldo untuk rekap pegawai"
                : "Sisa kuota cuti tahun berjalan"
            }
            href={metrics.saldoCutiScope === "all" ? "/cuti/kelola" : "/cuti"}
            icon={CalendarOff}
            tone="blue"
          />
        ) : null}
      </section>

      {isApprovalCuti && (
        <section className="rounded-[24px] border border-border/60 bg-card p-4 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-medium text-foreground sm:text-lg">
                Pengajuan Cuti Menunggu Persetujuan
              </h2>
              <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                {metrics.cutiMenungguApproval > 0
                  ? `${metrics.cutiMenungguApproval} pengajuan menunggu persetujuan.`
                  : "Tidak ada pengajuan cuti menunggu approval."}
              </p>
            </div>
            <Link
              href="/cuti?tab=approval"
              className="inline-flex shrink-0 items-center gap-1 max-lg:min-h-[44px] pointer-coarse:min-h-[44px] text-xs font-medium text-primary-text hover:underline sm:text-sm"
            >
              Lihat semua
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {pendingItems.length > 0 ? (
            <div className="mt-4 grid gap-3 sm:mt-5">
              {pendingItems.map((item) => (
                <Link
                  key={item.id}
                  href={`/cuti?tab=approval&highlight=${encodeURIComponent(item.id)}`}
                  className="grid gap-2 rounded-2xl border border-border/60 bg-muted/25 p-4 transition-colors hover:bg-muted/45 sm:grid-cols-[1fr_auto] sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="rounded-full text-[10px]">
                        {JENIS_CUTI_LABELS[item.jenisCuti] ?? item.jenisCuti}
                      </Badge>
                      <Badge variant="outline" className="rounded-full text-[10px]">
                        {item.jumlahHari} hari
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatTanggalPendek(item.tanggalMulai)} –{" "}
                        {formatTanggalPendek(item.tanggalSelesai)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-1 text-sm font-medium text-foreground">
                      {item.userName ?? "(Tanpa nama)"}
                    </p>
                    {item.alasan && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                        {item.alasan}
                      </p>
                    )}
                  </div>
                  <Button asChild size="sm" variant="outline" className="w-full sm:w-auto">
                    <span>Proses</span>
                  </Button>
                </Link>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-border/60 bg-muted/25 px-4 py-6 text-center text-sm text-muted-foreground sm:mt-5">
              Belum ada pengajuan cuti yang perlu Anda proses.
            </div>
          )}
        </section>
      )}
    </>
  );
}
