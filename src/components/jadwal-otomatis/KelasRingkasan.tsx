import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Clock,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getTodayIsoInJakarta } from "@/lib/utils";
import { deriveKelasStatus } from "@/lib/jadwal-otomatis/kelas-status";
import type { KelasOtomatisRow } from "@/server/actions/jadwal-otomatis/kelasOtomatis";

interface KelasRingkasanProps {
  classes: KelasOtomatisRow[];
}

export function KelasRingkasan({ classes }: KelasRingkasanProps) {
  const today = getTodayIsoInJakarta();
  const nonCancelledClasses = classes.filter(
    (item) => item.status !== "cancelled",
  );
  const operationalClasses = classes.filter((item) => {
    const status = deriveKelasStatus(item, today);
    return status !== "cancelled" && status !== "completed";
  });
  const berjalan = operationalClasses.filter(
    (item) => deriveKelasStatus(item, today) === "ongoing",
  ).length;
  const belumTerjadwal = operationalClasses.filter(
    (item) => deriveKelasStatus(item, today) === "draft",
  );
  const belumUjian = operationalClasses.filter(
    (item) => item.totalSessions > 0 && !item.hasJadwalUjian,
  );

  const kpiCards = [
    {
      label: "Total Kelas",
      value: nonCancelledClasses.length,
      icon: CalendarDays,
      hint: "Tidak termasuk yang dibatalkan",
    },
    {
      label: "Berjalan",
      value: berjalan,
      icon: Clock,
      hint: "Periode kelas sedang berlangsung",
    },
    {
      label: "Belum Terjadwal",
      value: belumTerjadwal.length,
      icon: AlertTriangle,
      hint: "Belum memiliki sesi",
    },
    {
      label: "Belum Punya Ujian",
      value: belumUjian.length,
      icon: ClipboardList,
      hint: "Sesi ada, jadwal ujian belum dibuat",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label} className="rounded-[20px]">
              <CardContent className="flex items-start gap-3 pt-5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">
                    {card.label}
                  </p>
                  <p className="text-2xl font-semibold tabular-nums">
                    {card.value}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {card.hint}
                  </p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {(belumTerjadwal.length > 0 || belumUjian.length > 0) && (
        <Card className="rounded-[20px]">
          <CardContent className="pt-5">
            <div className="mb-3 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <p className="text-sm font-medium">Perlu tindakan</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <ActionList
                title="Kelas belum punya sesi"
                items={belumTerjadwal}
                emptyLabel="Semua kelas sudah punya sesi."
              />
              <ActionList
                title="Kelas belum punya jadwal ujian"
                items={belumUjian}
                emptyLabel="Semua kelas dengan sesi sudah punya jadwal ujian."
              />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ActionList({
  title,
  items,
  emptyLabel,
}: {
  title: string;
  items: KelasOtomatisRow[];
  emptyLabel: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
        <Badge variant="outline" className="text-[10px]">
          {items.length}
        </Badge>
      </div>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
          {emptyLabel}
        </p>
      ) : (
        items.slice(0, 4).map((item) => (
          <Link
            key={item.id}
            href={`/jadwal-otomatis/${item.id}`}
            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/50"
          >
            <span className="min-w-0 truncate">{item.namaKelas}</span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              {item.programName}
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        ))
      )}
    </div>
  );
}
