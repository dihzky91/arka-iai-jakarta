"use client";

import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";
import type { ProjectCentricData, RoleDashboardData } from "@/server/actions/statistics";

/** Hanya memakai data yang sudah disaring capability di server; tanpa query baru. */
export function getAttentionItems(data: RoleDashboardData, projectData: ProjectCentricData | null) {
  const { kepegawaian, persuratan, keuangan } = data;
  return [
    { label: "task melewati deadline", count: projectData?.overdueTasks ?? 0, href: "/projects" },
    { label: "pengumuman belum dibaca", count: projectData?.unreadAnnouncements ?? 0, href: "/pengumuman" },
    {
      label: "cuti menunggu persetujuan",
      count: kepegawaian?.cutiScope === "approval" ? kepegawaian.cutiMenungguApproval : 0,
      href: "/dashboard?tab=kepegawaian",
    },
    { label: "surat masuk baru", count: persuratan?.canSuratMasuk ? persuratan.suratMasukBaru : 0, href: "/surat-masuk" },
    { label: "disposisi belum dibaca", count: persuratan?.disposisiScope ? persuratan.disposisiBelumDibaca : 0, href: "/disposisi" },
    { label: "batch honorarium menunggu keuangan", count: keuangan?.batchDikirimKeuangan ?? 0, href: "/dashboard?tab=keuangan" },
  ].filter((item) => item.count > 0);
}

export function NeedsAttentionWidget({
  data,
  projectData,
}: {
  data: RoleDashboardData;
  projectData: ProjectCentricData | null;
}) {
  const items = getAttentionItems(data, projectData);

  if (items.length === 0) {
    return (
      <p className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-border/60 bg-card px-4 text-sm text-muted-foreground">
        <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
        Tidak ada yang perlu perhatian saat ini.
      </p>
    );
  }

  return (
    <section aria-label="Perlu Perhatian" className="rounded-[24px] border border-amber-500/40 bg-card p-4 shadow-sm">
      <h2 className="mb-2 text-sm font-medium">Perlu Perhatian</h2>
      <ul className="grid gap-1.5 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
        {items.map((item) => (
          <li key={item.label}>
            <Link href={item.href} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-muted/40 px-3 py-2 text-sm hover:bg-muted">
              <span className="font-semibold tabular-nums">{item.count}</span>
              <span className="min-w-0 flex-1">{item.label}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
