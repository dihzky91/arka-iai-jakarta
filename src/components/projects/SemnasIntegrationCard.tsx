"use client";

import { useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  syncSingleProjectFromSemnas,
  type ProjectDetailRow,
} from "@/server/actions/projects";

function formatRupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function SemnasIntegrationCard({
  project,
  onRefresh,
}: {
  project: ProjectDetailRow;
  onRefresh?: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  if (!project.semnasEventId) return null;

  const snap = project.semnasSnapshot;
  const metrics = snap?.metrics;

  function handleSync() {
    startTransition(async () => {
      const res = await syncSingleProjectFromSemnas(project.id);
      if (res.ok) {
        toast.success(res.message);
        onRefresh?.();
      } else {
        toast.error(res.message);
      }
    });
  }

  return (
    <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-indigo-500/15 text-xs font-bold text-indigo-600 dark:text-indigo-400">
            S
          </span>
          <div>
            <h3 className="text-sm font-semibold">Semnas JKT</h3>
            <p className="text-[11px] text-muted-foreground">
              Event #{project.semnasEventId}
              {project.semnasLastSyncedAt
                ? ` · Sync ${formatDistanceToNow(new Date(project.semnasLastSyncedAt), {
                    addSuffix: true,
                    locale: idLocale,
                  })}`
                : ""}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={handleSync}
          disabled={isPending}
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Sync
        </Button>
      </div>

      {snap ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Badge
            variant="outline"
            className={
              snap.isPublished
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300"
                : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300"
            }
          >
            {snap.isPublished ? "Terpublikasi" : "Draft Semnas"}
          </Badge>
          <Badge variant="outline" className="text-xs">
            {snap.isRegistrationOpen ? "Pendaftaran Dibuka" : "Pendaftaran Ditutup"}
          </Badge>
        </div>
      ) : null}

      {metrics ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          <div>
            <dt className="flex items-center gap-1 text-xs text-muted-foreground">
              <Users className="h-3 w-3" /> Pendaftar
            </dt>
            <dd className="font-medium tabular-nums">{metrics.totalRegistered}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Lunas / Terkonfirmasi</dt>
            <dd className="font-medium tabular-nums">{metrics.confirmedPaid}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Hadir (Check-in)</dt>
            <dd className="font-medium tabular-nums">{metrics.checkedIn}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Estimasi Pendapatan</dt>
            <dd className="font-medium tabular-nums">
              {formatRupiah(metrics.totalRevenue)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Sponsor</dt>
            <dd className="font-medium tabular-nums">{metrics.sponsorCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Evaluasi Masuk</dt>
            <dd className="font-medium tabular-nums">{metrics.evaluationCount}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-xs text-muted-foreground">
          Klik Sync untuk memuat ringkasan peserta dan status terbaru dari Semnas JKT.
        </p>
      )}

      {snap?.adminUrl || snap?.publicUrl ? (
        <div className="mt-3.5 flex flex-wrap gap-2 border-t border-border/50 pt-3">
          {snap.adminUrl ? (
            <a
              href={snap.adminUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <ExternalLink className="h-3 w-3" />
              Kelola di Semnas
            </a>
          ) : null}
          {snap.publicUrl ? (
            <a
              href={snap.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
            >
              <Globe className="h-3 w-3" />
              Halaman Publik
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
