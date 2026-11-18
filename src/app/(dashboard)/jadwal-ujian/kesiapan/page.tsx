import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CalendarClock, ClipboardList, Users } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { listKelasOtomatis } from "@/server/actions/jadwal-otomatis/kelasOtomatis";
import { listUjian } from "@/server/actions/jadwal-ujian/ujian";
import { getTodayIsoInJakarta } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Konflik & Kesiapan Ujian | ARKA",
};

function formatDate(dateStr: string) {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default async function Page() {
  const access = await getCurrentUserAccess();
  const isSuperAdmin = Boolean(access?.isSuperAdmin);
  const capabilities = new Set(access?.capabilities ?? []);
  const canViewPelatihan =
    isSuperAdmin || capabilities.has("jadwal_pelatihan:view");
  const canViewUjian =
    isSuperAdmin || capabilities.has("jadwal_ujian:view");

  if (!canViewUjian) {
    return (
      <PageWrapper
        title="Konflik & Kesiapan Ujian"
        description="Pantau kesiapan jadwal ujian dan konflik pengawas."
      >
        <Card className="rounded-[20px]">
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Anda tidak memiliki akses untuk melihat data ujian.
          </CardContent>
        </Card>
      </PageWrapper>
    );
  }

  const [classes, ujianResult] = await Promise.all([
    canViewPelatihan
      ? listKelasOtomatis()
      : Promise.resolve([] as Awaited<ReturnType<typeof listKelasOtomatis>>),
    listUjian(),
  ]);

  const today = getTodayIsoInJakarta();
  const classesWithoutExam = classes.filter(
    (item) =>
      item.status !== "cancelled" &&
      item.totalSessions > 0 &&
      !item.hasJadwalUjian,
  );
  const examsWithoutPengawas = ujianResult.rows.filter(
    (row) => row.tanggalUjian >= today && row.jumlahPengawas === 0,
  );
  const conflictExams = ujianResult.rows.filter(
    (row) => row.adaKonflik || row.adaKonflikAdminJaga,
  );

  return (
    <PageWrapper
      title="Konflik & Kesiapan Ujian"
      description="Pantau kelas yang belum punya jadwal ujian, ujian tanpa pengawas, dan konflik penugasan."
    >
      <div className="grid gap-4 lg:grid-cols-3">
        <ReadinessCard
          title="Kelas belum punya jadwal ujian"
          description="Kelas dengan sesi ujian tetapi belum dibuatkan jadwal."
          count={classesWithoutExam.length}
          icon={ClipboardList}
          items={classesWithoutExam.slice(0, 8).map((item) => ({
            id: item.id,
            title: item.namaKelas,
            subtitle: `${item.programName} · ${item.totalSessions} sesi`,
            href: `/jadwal-otomatis/${item.id}`,
          }))}
          emptyText="Semua kelas dengan sesi sudah punya jadwal ujian."
        />

        <ReadinessCard
          title="Ujian tanpa pengawas"
          description="Jadwal ujian hari ini atau ke depan yang belum memiliki pengawas."
          count={examsWithoutPengawas.length}
          icon={Users}
          items={examsWithoutPengawas.slice(0, 8).map((row) => ({
            id: row.id,
            title: row.namaKelas,
            subtitle: `${formatDate(row.tanggalUjian)} · ${row.jamMulai}–${row.jamSelesai}`,
            href: `/jadwal-ujian/${row.id}`,
          }))}
          emptyText="Semua jadwal ujian mendatang sudah punya pengawas."
        />

        <ReadinessCard
          title="Konflik pengawas / admin jaga"
          description="Jadwal ujian dengan penugasan yang bentrok."
          count={conflictExams.length}
          icon={AlertTriangle}
          tone="destructive"
          items={conflictExams.slice(0, 8).map((row) => ({
            id: row.id,
            title: row.namaKelas,
            subtitle: `${formatDate(row.tanggalUjian)} · ${row.jamMulai}–${row.jamSelesai}`,
            href: `/jadwal-ujian/${row.id}`,
          }))}
          emptyText="Tidak ada konflik penugasan."
        />
      </div>

      <Card className="mt-4 rounded-[20px]">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarClock className="h-4 w-4" />
            Data dihitung dari jadwal ujian dan kelas pelatihan saat ini.
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/jadwal-ujian">Buka Jadwal Ujian</Link>
          </Button>
        </CardContent>
      </Card>
    </PageWrapper>
  );
}

function ReadinessCard({
  title,
  description,
  count,
  icon: Icon,
  items,
  emptyText,
  tone = "default",
}: {
  title: string;
  description: string;
  count: number;
  icon: typeof ClipboardList;
  items: Array<{ id: string; title: string; subtitle: string; href: string }>;
  emptyText: string;
  tone?: "default" | "destructive";
}) {
  return (
    <Card className="rounded-[20px]">
      <CardHeader className="border-b border-border">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm">{title}</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          </div>
          <Badge variant={tone === "destructive" ? "destructive" : "secondary"}>
            {count}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 pt-4">
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-xs text-muted-foreground">
            {emptyText}
          </p>
        ) : (
          items.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              className="block rounded-lg border px-3 py-2 transition-colors hover:bg-muted/50"
            >
              <p className="truncate text-sm font-medium">{item.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {item.subtitle}
              </p>
            </Link>
          ))
        )}
        {count > items.length && (
          <p className="text-xs text-muted-foreground">
            +{count - items.length} item lainnya
          </p>
        )}
      </CardContent>
    </Card>
  );
}
