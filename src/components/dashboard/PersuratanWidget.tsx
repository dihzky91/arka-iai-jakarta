"use client";

import Link from "next/link";
import {
  FileText,
  Inbox,
  Mail,
  PenLine,
  Send,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DashboardActivityList } from "@/components/dashboard/DashboardActivityList";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { QuickActionButton } from "@/components/dashboard/QuickActionButton";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import {
  resolvePersuratanQuickActions,
  type QuickActionIconKey,
} from "@/lib/dashboard-quick-actions";
import { formatTanggalPendek } from "@/lib/utils";
import type {
  PersuratanMetrics,
  RecentSuratMasukItem,
  RecentDisposisiItem,
} from "@/server/actions/statistics";

interface PersuratanWidgetProps {
  metrics: PersuratanMetrics;
  recentSuratMasuk: RecentSuratMasukItem[];
  recentDisposisi: RecentDisposisiItem[];
}

const STATUS_LABELS: Record<string, string> = {
  diterima: "Diterima",
  diproses: "Diproses",
  diarsip: "Diarsip",
  dibatalkan: "Dibatalkan",
  belum_dibaca: "Belum dibaca",
  dibaca: "Dibaca",
  selesai: "Selesai",
};

const JENIS_LABELS: Record<string, string> = {
  undangan: "Undangan",
  pemberitahuan: "Pemberitahuan",
  permohonan: "Permohonan",
  keputusan: "Keputusan",
  mou: "MOU",
  balasan: "Balasan",
  edaran: "Edaran",
  keterangan: "Keterangan",
  tugas: "Tugas",
  lainnya: "Lainnya",
};

const PERSURATAN_ICON_MAP: Record<QuickActionIconKey, LucideIcon> = {
  inbox: Inbox,
  send: Send,
  mail: Mail,
  file_text: FileText,
  timer: Inbox,
  calendar_off: Inbox,
  check_square: Inbox,
  briefcase: Inbox,
  folder_kanban: Inbox,
  award: Inbox,
  banknote: Inbox,
  calendar_days: Inbox,
  users: Inbox,
  settings: Inbox,
};

export function PersuratanWidget({
  metrics,
  recentSuratMasuk,
  recentDisposisi,
}: PersuratanWidgetProps) {
  const { capabilities, isSuperAdmin } = useDashboard();
  const quickActions = resolvePersuratanQuickActions({
    capabilities,
    isSuperAdmin,
  });

  const showLists = metrics.canSuratMasuk || metrics.disposisiScope !== null;

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.canSuratMasuk && (
          <MetricCard
            label="Surat Masuk Baru"
            value={String(metrics.suratMasukBaru)}
            hint={`${metrics.suratMasukDiproses} sedang diproses`}
            href="/surat-masuk"
            icon={Inbox}
            tone="blue"
          />
        )}
        {metrics.disposisiScope !== null && (
          <MetricCard
            label={
              metrics.disposisiScope === "all"
                ? "Disposisi Belum Dibaca"
                : "Disposisi Saya"
            }
            value={String(metrics.disposisiBelumDibaca)}
            hint={
              metrics.disposisiScope === "all"
                ? `Seluruh sistem · ${metrics.disposisiAktif} aktif`
                : `Untuk Anda · ${metrics.disposisiAktif} belum selesai`
            }
            href="/disposisi"
            icon={Mail}
            tone="amber"
          />
        )}
        {metrics.canSuratKeluar && (
          <>
            <MetricCard
              label="Perlu Review"
              value={String(metrics.suratKeluarReview)}
              hint="Surat keluar menunggu persetujuan atau reviu"
              href="/surat-keluar"
              icon={PenLine}
              tone="violet"
            />
            <MetricCard
              label="Pengarsipan"
              value={String(metrics.suratKeluarArsip)}
              hint="Siapkan nomor, QR, dan file final"
              href="/surat-keluar"
              icon={FileText}
              tone="emerald"
            />
          </>
        )}
      </section>

      {showLists && (
        <section
          className={
            metrics.canSuratMasuk && metrics.disposisiScope !== null
              ? "grid gap-5 xl:grid-cols-2"
              : "grid gap-5"
          }
        >
          {metrics.canSuratMasuk && (
            <DashboardActivityList
              title="Surat Masuk Terbaru"
              description="5 surat masuk paling baru di sistem."
              detailHref="/surat-masuk"
              hasItems={recentSuratMasuk.length > 0}
              emptyIcon={Inbox}
              emptyTitle="Belum ada surat masuk"
              emptyDescription="Surat masuk terbaru akan tampil di sini setelah dicatat."
            >
              {recentSuratMasuk.map((item) => (
                <Link
                  key={item.id}
                  href={`/surat-masuk?focus=${item.id}`}
                  className="flex flex-col gap-1 rounded-2xl border border-border/60 bg-muted/25 px-4 py-3 transition-colors hover:bg-muted/45"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="rounded-full text-[10px]">
                      {JENIS_LABELS[item.jenisSurat] ?? item.jenisSurat}
                    </Badge>
                    {item.status && (
                      <Badge variant="outline" className="rounded-full text-[10px]">
                        {STATUS_LABELS[item.status] ?? item.status}
                      </Badge>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {formatTanggalPendek(item.tanggalDiterima)}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-sm font-medium text-foreground">
                    {item.perihal}
                  </p>
                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    Dari: {item.pengirim}
                  </p>
                </Link>
              ))}
            </DashboardActivityList>
          )}

          {metrics.disposisiScope !== null && (
            <DashboardActivityList
              title="Disposisi untuk Anda"
              description="Disposisi belum selesai yang ditujukan ke Anda."
              detailHref="/disposisi"
              hasItems={recentDisposisi.length > 0}
              emptyIcon={Mail}
              emptyTitle="Tidak ada disposisi aktif"
              emptyDescription="Disposisi yang perlu Anda tindak lanjuti akan tampil di sini."
            >
              {recentDisposisi.map((item) => (
                <Link
                  key={item.id}
                  href="/disposisi"
                  className="flex flex-col gap-1 rounded-2xl border border-border/60 bg-muted/25 px-4 py-3 transition-colors hover:bg-muted/45"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {item.status && (
                      <Badge
                        variant={item.status === "belum_dibaca" ? "default" : "outline"}
                        className="rounded-full text-[10px]"
                      >
                        {STATUS_LABELS[item.status] ?? item.status}
                      </Badge>
                    )}
                    {item.batasWaktu && (
                      <Badge variant="outline" className="rounded-full text-[10px]">
                        Batas: {formatTanggalPendek(item.batasWaktu)}
                      </Badge>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {item.tanggalDisposisi
                        ? formatTanggalPendek(item.tanggalDisposisi)
                        : "-"}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-sm font-medium text-foreground">
                    {item.perihal}
                  </p>
                  {item.dariUserName && (
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      Dari: {item.dariUserName}
                    </p>
                  )}
                </Link>
              ))}
            </DashboardActivityList>
          )}
        </section>
      )}

      {quickActions.length > 0 && (
        <section className="rounded-[24px] border border-border/60 bg-card p-4 shadow-sm sm:p-6">
          <h2 className="text-base font-medium text-foreground sm:text-lg">
            Aksi Cepat Persuratan
          </h2>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
            Jalur singkat sesuai kewenangan persuratan Anda.
          </p>
          <div className="mt-4 grid gap-3 sm:mt-5 sm:grid-cols-2 lg:grid-cols-4">
            {quickActions.map((action) => (
              <QuickActionButton
                key={action.id}
                href={action.href}
                label={action.label}
                description={action.description}
                icon={PERSURATAN_ICON_MAP[action.iconKey]}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
