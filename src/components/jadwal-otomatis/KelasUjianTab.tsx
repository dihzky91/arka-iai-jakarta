import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { JadwalUjianIntegrasi } from "./JadwalUjianIntegrasi";
import type {
  KelasUjianLinked,
  UjianRingkasRow,
} from "@/server/actions/jadwal-otomatis/integrasi";
import { APP_TIME_ZONE, parseIsoDateInJakarta } from "@/lib/utils";

interface KelasUjianTabProps {
  kelasId: string;
  canManage: boolean;
  canViewUjian: boolean;
  linkedKelasUjian: KelasUjianLinked | null;
  hasExamSessions: boolean;
  unscheduledExamSessions: number;
  examRows: UjianRingkasRow[];
}

function formatDate(dateStr: string) {
  return parseIsoDateInJakarta(dateStr).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

export function KelasUjianTab({
  kelasId,
  canManage,
  canViewUjian,
  linkedKelasUjian,
  hasExamSessions,
  unscheduledExamSessions,
  examRows,
}: KelasUjianTabProps) {
  const tanpaPengawas = examRows.filter((row) => row.jumlahPengawas === 0);
  const konflik = examRows.filter((row) => row.adaKonflik);
  const totalPengawas = examRows.reduce(
    (total, row) => total + row.jumlahPengawas,
    0,
  );

  return (
    <div className="space-y-4">
      <JadwalUjianIntegrasi
        kelasId={kelasId}
        canManage={canManage}
        linkedKelasUjian={linkedKelasUjian}
        hasExamSessions={hasExamSessions}
        unscheduledExamSessions={unscheduledExamSessions}
      />

      {!canViewUjian ? (
        <Card className="rounded-[20px]">
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Anda tidak memiliki akses untuk melihat detail jadwal ujian.
          </CardContent>
        </Card>
      ) : linkedKelasUjian ? (
        <Card className="rounded-[24px]">
          <CardHeader className="border-b border-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Kesiapan &amp; Pengawas Ujian</CardTitle>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/jadwal-ujian?kelas=${encodeURIComponent(
                    linkedKelasUjian.namaKelas,
                  )}`}
                >
                  <ExternalLink className="h-4 w-4 mr-1" />
                  Buka Jadwal Ujian
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard
                label="Jadwal Ujian"
                value={`${examRows.length} sesi`}
                icon={CheckCircle2}
                tone="text-emerald-600"
              />
              <StatCard
                label="Total Pengawas"
                value={`${totalPengawas} penugasan`}
                icon={Users}
                tone="text-sky-600"
              />
              <StatCard
                label="Perlu Perhatian"
                value={`${tanpaPengawas.length + konflik.length} item`}
                icon={AlertTriangle}
                tone={
                  tanpaPengawas.length + konflik.length > 0
                    ? "text-amber-600"
                    : "text-muted-foreground"
                }
              />
            </div>

            {(tanpaPengawas.length > 0 || konflik.length > 0) && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                {tanpaPengawas.length > 0 && (
                  <p>
                    {tanpaPengawas.length} jadwal ujian belum memiliki pengawas.
                  </p>
                )}
                {konflik.length > 0 && (
                  <p className="flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4" />
                    {konflik.length} jadwal ujian memiliki konflik pengawas.
                  </p>
                )}
              </div>
            )}

            {examRows.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                Belum ada jadwal ujian yang terdaftar.
              </p>
            ) : (
              <div className="divide-y rounded-xl border">
                {examRows.map((exam) => (
                  <div
                    key={exam.id}
                    className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{formatDate(exam.tanggalUjian)}</p>
                      <p className="text-xs text-muted-foreground">
                        {exam.jamMulai}–{exam.jamSelesai} ·{" "}
                        {exam.mataPelajaran.join(" & ")}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {exam.pengawas.length === 0 ? (
                          <Badge variant="outline">Belum ada pengawas</Badge>
                        ) : (
                          exam.pengawas.map((pengawas) => (
                            <Badge
                              key={pengawas.id}
                              variant={pengawas.konflik ? "destructive" : "secondary"}
                            >
                              {pengawas.nama}
                            </Badge>
                          ))
                        )}
                        {exam.adaKonflik && (
                          <Badge variant="destructive">Konflik</Badge>
                        )}
                      </div>
                    </div>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/jadwal-ujian/${exam.id}`}>
                        Detail
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="rounded-[20px]">
          <CardContent className="pt-6 text-sm text-muted-foreground">
            {hasExamSessions
              ? "Sesi ujian sudah ada. Gunakan tombol di atas untuk membuat jadwal ujian."
              : "Kelas ini belum memiliki sesi ujian pada kurikulum."}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: typeof CheckCircle2;
  tone: string;
}) {
  return (
    <div className="rounded-xl border p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className={`h-4 w-4 ${tone}`} />
        {label}
      </div>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}
