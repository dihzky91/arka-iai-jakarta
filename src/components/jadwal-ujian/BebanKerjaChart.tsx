"use client";

import { useState, useTransition, useEffect, useMemo } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Cell,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Briefcase,
  Users,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  BarChart3,
  Sparkles,
} from "lucide-react";
import { getBebanKerja, type BebanKerjaRow } from "@/server/actions/jadwal-ujian/bebanKerja";

const PROGRAM_OPTIONS = ["Brevet AB", "Brevet C", "BFA", "Lainnya"] as const;

const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

const currentYear = new Date().getFullYear();
const YEARS = [currentYear - 1, currentYear, currentYear + 1];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts[1]?.charAt(0) ?? "";
  if (first && second) {
    return (first + second).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

interface BebanKerjaChartProps {
  initialData: BebanKerjaRow[];
}

export function BebanKerjaChart({ initialData }: BebanKerjaChartProps) {
  const [data, setData] = useState<BebanKerjaRow[]>(initialData);
  const [bulan, setBulan] = useState<string>("__all__");
  const [tahun, setTahun] = useState<string>(String(currentYear));
  const [program, setProgram] = useState<string>("__all__");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    startTransition(async () => {
      const result = await getBebanKerja({
        bulan: bulan !== "__all__" ? Number(bulan) : undefined,
        tahun: Number(tahun),
        program: program !== "__all__" ? (program as (typeof PROGRAM_OPTIONS)[number]) : undefined,
      });
      setData(result);
    });
  }, [bulan, tahun, program]);

  const chartData = useMemo(() => {
    return data.map((r) => ({
      nama: r.namaPengawas.split(" ")[0] ?? r.namaPengawas,
      namaLengkap: r.namaPengawas,
      tugas: r.jumlahTugas,
      konflik: r.jumlahKonflik,
    }));
  }, [data]);

  const totalTugas = useMemo(() => data.reduce((s, r) => s + r.jumlahTugas, 0), [data]);
  const totalKonflik = useMemo(() => data.reduce((s, r) => s + r.jumlahKonflik, 0), [data]);
  const avgTugasNum = useMemo(() => {
    if (data.length === 0) return 0;
    return Number((totalTugas / data.length).toFixed(1));
  }, [data, totalTugas]);

  const maxPengawas = useMemo(() => {
    if (data.length === 0) return null;
    return [...data].sort((a, b) => b.jumlahTugas - a.jumlahTugas)[0];
  }, [data]);

  const maxTugas = useMemo(() => {
    return maxPengawas ? Math.max(maxPengawas.jumlahTugas, 1) : 1;
  }, [maxPengawas]);

  return (
    <div className="space-y-6">
      {/* ── KPI Summary Cards ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Tugas */}
        <Card className="rounded-[20px] border border-border/70 shadow-sm bg-gradient-to-br from-card to-blue-50/20 dark:to-blue-950/10">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Total Penugasan</p>
                <h3 className="text-2xl font-bold tracking-tight text-foreground mt-1 tabular-nums">
                  {totalTugas}{" "}
                  <span className="text-xs font-normal text-muted-foreground">Sesi</span>
                </h3>
              </div>
              <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Briefcase className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3 flex items-center gap-1">
              <span>{data.length} pengawas terdata</span>
            </p>
          </CardContent>
        </Card>

        {/* Rata-Rata Beban */}
        <Card className="rounded-[20px] border border-border/70 shadow-sm bg-gradient-to-br from-card to-indigo-50/20 dark:to-indigo-950/10">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Rata-Rata Beban</p>
                <h3 className="text-2xl font-bold tracking-tight text-foreground mt-1 tabular-nums">
                  {avgTugasNum}{" "}
                  <span className="text-xs font-normal text-muted-foreground">Tugas/Org</span>
                </h3>
              </div>
              <div className="h-10 w-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3 flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>Target pemerataan tugas</span>
            </p>
          </CardContent>
        </Card>

        {/* Beban Tertinggi */}
        <Card className="rounded-[20px] border border-border/70 shadow-sm bg-gradient-to-br from-card to-amber-50/20 dark:to-amber-950/10">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <p className="text-xs font-medium text-muted-foreground">Beban Tertinggi</p>
                <h3 className="text-lg font-bold tracking-tight text-foreground mt-1 truncate">
                  {maxPengawas?.namaPengawas ?? "-"}
                </h3>
              </div>
              <div className="h-10 w-10 shrink-0 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <p className="text-xs text-amber-700 dark:text-amber-300 font-medium mt-3">
              {maxPengawas?.jumlahTugas ?? 0} penugasan
            </p>
          </CardContent>
        </Card>

        {/* Status Konflik */}
        <Card className="rounded-[20px] border border-border/70 shadow-sm bg-gradient-to-br from-card to-emerald-50/20 dark:to-emerald-950/10">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Status Jadwal</p>
                <h3 className="text-2xl font-bold tracking-tight mt-1">
                  {totalKonflik === 0 ? (
                    <span className="text-emerald-600 dark:text-emerald-400">Aman</span>
                  ) : (
                    <span className="text-destructive tabular-nums">{totalKonflik} Konflik</span>
                  )}
                </h3>
              </div>
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center ${
                  totalKonflik === 0
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "bg-destructive/10 text-destructive"
                }`}
              >
                {totalKonflik === 0 ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              {totalKonflik === 0 ? "Tidak ada bentrok jadwal" : "Perlu penyesuaian jadwal"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* ── Main Chart Section ───────────────────────────────────────── */}
      <Card className="rounded-[24px] border border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/60 pb-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-blue-600" />
                <CardTitle className="text-lg">Distribusi Beban Kerja Pengawas</CardTitle>
              </div>
              <CardDescription className="mt-1">
                Visualisasi perbandingan jumlah tugas antar pengawas pada periode terpilih.
              </CardDescription>
            </div>

            {/* Filter controls */}
            <div className="flex flex-wrap items-center gap-2">
              <Select value={bulan} onValueChange={setBulan}>
                <SelectTrigger className="w-[140px] bg-background">
                  <SelectValue placeholder="Semua Bulan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Semua Bulan</SelectItem>
                  {MONTHS.map((m, i) => (
                    <SelectItem key={i + 1} value={String(i + 1)}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={tahun} onValueChange={setTahun}>
                <SelectTrigger className="w-[100px] bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={program} onValueChange={setProgram}>
                <SelectTrigger className="w-[145px] bg-background">
                  <SelectValue placeholder="Semua Program" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Semua Program</SelectItem>
                  {PROGRAM_OPTIONS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {isPending && (
                <span className="text-xs text-muted-foreground animate-pulse ml-1">
                  Memuat...
                </span>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-6">
          {chartData.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground mb-3">
                <BarChart3 className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-foreground">Tidak ada data untuk periode ini</p>
              <p className="text-xs text-muted-foreground mt-1">
                Coba sesuaikan filter bulan, tahun, atau program di atas.
              </p>
            </div>
          ) : (
            <div className="w-full">
              {/* Legend & guide */}
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4 text-xs text-muted-foreground px-2">
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm bg-gradient-to-t from-blue-600 to-sky-400 inline-block" />
                    <span>Jumlah Tugas</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-500 inline-block" />
                    <span>Garis Rata-rata ({avgTugasNum})</span>
                  </div>
                </div>
                <span className="italic text-[11px]">Arahkan kursor ke grafik untuk rincian</span>
              </div>

              <div className="h-[340px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 20, right: 24, left: -10, bottom: 20 }}
                  >
                    <defs>
                      {/* Gradient Modern Biru ARKA */}
                      <linearGradient id="barBlueGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38bdf8" />
                        <stop offset="60%" stopColor="#2563eb" />
                        <stop offset="100%" stopColor="#1d4ed8" />
                      </linearGradient>

                      {/* Gradient untuk bar dengan konflik */}
                      <linearGradient id="barConflictGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#f87171" />
                        <stop offset="100%" stopColor="#dc2626" />
                      </linearGradient>
                    </defs>

                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="currentColor"
                      className="text-border/60"
                    />

                    <XAxis
                      dataKey="nama"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                      dy={8}
                    />

                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }}
                      dx={-4}
                    />

                    <Tooltip
                      cursor={{ fill: "rgba(59, 130, 246, 0.06)", radius: 8 }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0]?.payload;
                        const pct = totalTugas > 0 ? Math.round((d.tugas / totalTugas) * 100) : 0;
                        const isAboveAvg = d.tugas > avgTugasNum;

                        return (
                          <div className="rounded-xl border border-border/80 bg-background/95 backdrop-blur-md p-3.5 shadow-xl text-xs space-y-2 min-w-[190px]">
                            <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                              <div className="h-6 w-6 rounded-md bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-semibold flex items-center justify-center text-[10px]">
                                {getInitials(d.namaLengkap)}
                              </div>
                              <p className="font-semibold text-sm text-foreground truncate">
                                {d.namaLengkap}
                              </p>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-muted-foreground">
                                <span>Beban Tugas:</span>
                                <span className="font-bold text-foreground text-sm tabular-nums">
                                  {d.tugas}{" "}
                                  <span className="text-[10px] font-normal text-muted-foreground">
                                    sesi ({pct}%)
                                  </span>
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-muted-foreground">
                                <span>Vs Rata-rata:</span>
                                <span
                                  className={`font-medium tabular-nums ${
                                    isAboveAvg
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-blue-600 dark:text-blue-400"
                                  }`}
                                >
                                  {isAboveAvg ? `+${(d.tugas - avgTugasNum).toFixed(1)}` : `${(d.tugas - avgTugasNum).toFixed(1)}`}
                                </span>
                              </div>

                              {d.konflik > 0 && (
                                <div className="flex items-center justify-between text-destructive pt-1 border-t border-destructive/20 font-medium">
                                  <span>Konflik:</span>
                                  <span className="tabular-nums">{d.konflik} bentrok</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />

                    {/* Reference Line untuk Nilai Rata-rata */}
                    {avgTugasNum > 0 && (
                      <ReferenceLine
                        y={avgTugasNum}
                        stroke="#f59e0b"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        label={{
                          value: `Rata-rata: ${avgTugasNum}`,
                          position: "top",
                          fill: "#d97706",
                          fontSize: 11,
                          fontWeight: 500,
                        }}
                      />
                    )}

                    <Bar
                      dataKey="tugas"
                      maxBarSize={44}
                      radius={[8, 8, 2, 2]}
                    >
                      {chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.konflik > 0 ? "url(#barConflictGradient)" : "url(#barBlueGradient)"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Table Detail Section ─────────────────────────────────────── */}
      <Card className="rounded-[24px] border border-border/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-border/60 bg-muted/20 px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Tabel Detail Beban Kerja</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Rincian proporsi pembagian tugas dan status toleransi per pengawas.
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-xs">
              {data.length} Pengawas
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/60 bg-muted/30 text-xs text-muted-foreground uppercase tracking-wider">
                  <th className="text-left py-3 px-6 font-semibold">Pengawas</th>
                  <th className="text-left py-3 px-4 font-semibold">Distribusi Beban</th>
                  <th className="text-center py-3 px-4 font-semibold">Status</th>
                  <th className="text-right py-3 px-4 font-semibold">Tugas</th>
                  <th className="text-right py-3 px-6 font-semibold">Konflik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {data.map((r) => {
                  const pct = Math.round((r.jumlahTugas / maxTugas) * 100);
                  const isHigh = r.jumlahTugas > avgTugasNum + 1.5;
                  const isLow = r.jumlahTugas < avgTugasNum - 1.5;

                  return (
                    <tr
                      key={r.pengawasId}
                      className="hover:bg-muted/30 transition-colors group"
                    >
                      {/* Pengawas dengan Avatar */}
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-semibold text-xs flex items-center justify-center shrink-0">
                            {getInitials(r.namaPengawas)}
                          </div>
                          <div>
                            <span className="font-medium text-foreground block">
                              {r.namaPengawas}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {totalTugas > 0 ? Math.round((r.jumlahTugas / totalTugas) * 100) : 0}% dari seluruh tugas
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Mini Progress Bar */}
                      <td className="py-3 px-4 w-48 min-w-[140px]">
                        <div className="space-y-1">
                          <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-4 text-center">
                        {isHigh ? (
                          <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 text-[11px] font-normal">
                            Beban Tinggi
                          </Badge>
                        ) : isLow ? (
                          <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300 border-sky-200 text-[11px] font-normal">
                            Beban Ringan
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 text-[11px] font-normal">
                            Seimbang
                          </Badge>
                        )}
                      </td>

                      {/* Jumlah Tugas */}
                      <td className="py-3 px-4 text-right font-semibold tabular-nums text-foreground">
                        {r.jumlahTugas}
                      </td>

                      {/* Konflik */}
                      <td className="py-3 px-6 text-right tabular-nums">
                        {r.jumlahKonflik > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-destructive">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {r.jumlahKonflik}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/70 text-xs">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {data.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-muted-foreground">
                      Tidak ada data pengawas pada periode ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
