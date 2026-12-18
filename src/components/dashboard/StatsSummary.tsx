"use client";

import { FileInput, FileOutput, Network, Users, type LucideIcon } from "lucide-react";
import { MetricCard } from "@/components/dashboard/MetricCard";
import type { DashboardStats } from "@/server/actions/statistics";

interface StatsChartsProps {
  stats: DashboardStats;
}

export function StatsSummary({ stats }: StatsChartsProps) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        title="Total Surat Keluar"
        value={stats.totalSuratKeluar}
        description="Seluruh periode"
        icon={FileOutput}
        tone="blue"
      />
      <StatCard
        title="Total Surat Masuk"
        value={stats.totalSuratMasuk}
        description="Seluruh periode"
        icon={FileInput}
        tone="emerald"
      />
      <StatCard
        title="Total Disposisi"
        value={stats.totalDisposisi}
        description="Seluruh periode"
        icon={Network}
        tone="amber"
      />
      <StatCard
        title="Total Pegawai"
        value={stats.totalPegawai}
        description="Pegawai aktif"
        icon={Users}
        tone="violet"
      />
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
  icon,
  tone,
}: {
  title: string;
  value: number;
  description: string;
  icon: LucideIcon;
  tone: "blue" | "emerald" | "amber" | "violet";
}) {
  return (
    <MetricCard
      label={title}
      value={value.toLocaleString("id-ID")}
      hint={description}
      icon={icon}
      tone={tone}
    />
  );
}
