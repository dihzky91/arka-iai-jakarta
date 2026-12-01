"use client";

import { useState, useTransition } from "react";
import { Award, ExternalLink, Loader2, RefreshCw, ScrollText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getProjectCertificateInfo,
  type ProjectCertificateInfo,
} from "@/server/actions/projects";

export function CertificateSection({
  projectId,
  initialInfo,
}: {
  projectId: string;
  initialInfo?: ProjectCertificateInfo | null;
}) {
  const [info, setInfo] = useState<ProjectCertificateInfo | null | undefined>(
    initialInfo,
  );
  const [isPending, startTransition] = useTransition();

  function refresh() {
    startTransition(async () => {
      const result = await getProjectCertificateInfo(projectId);
      setInfo(result);
    });
  }

  if (!info) return null;

  // Compact strip when no participants yet
  if (info.participantCount === 0) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300">
            <Award className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight">Sertifikat</h3>
            <p className="truncate text-xs text-muted-foreground">
              {info.eventName ? `${info.eventName} · ` : ""}Belum ada peserta
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={refresh}
          disabled={isPending}
          title="Muat ulang data sertifikat"
          aria-label="Muat ulang data sertifikat"
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-300">
            <Award className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-semibold">Sertifikat</h3>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={refresh}
          disabled={isPending}
          title="Muat ulang data sertifikat"
          aria-label="Muat ulang data sertifikat"
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </Button>
      </div>

      <div className="mt-3 space-y-2 text-sm">
        {info.eventName ? (
          <div>
            <p className="text-xs text-muted-foreground">Kegiatan</p>
            <p className="font-medium">{info.eventName}</p>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{info.participantCount} peserta</span>
        </div>

        <Badge
          variant="outline"
          className="border-emerald-200 bg-emerald-50 text-xs text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          Sertifikat: {info.participantCount} diterbitkan
        </Badge>
      </div>

      <div className="mt-3">
        <Button asChild variant="outline" size="sm" className="w-full text-xs">
          <a
            href={`/sertifikat/kegiatan/${info.eventId}`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink className="h-3 w-3" />
            Buka Modul Sertifikat →
          </a>
        </Button>
      </div>
    </div>
  );
}
