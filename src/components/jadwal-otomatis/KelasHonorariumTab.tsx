import Link from "next/link";
import {
  Banknote,
  CheckCircle2,
  Clock,
  FileText,
  Hourglass,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { KelasHonorariumWhatsappSnapshot } from "@/server/actions/jadwal-otomatis/kelasOtomatis";

type SessionHonorariumStatus =
  | "outstanding"
  | "draft"
  | "submitted"
  | "paid"
  | null
  | undefined;

interface KelasHonorariumTabProps {
  snapshot: KelasHonorariumWhatsappSnapshot | null;
  sessionStatuses: Record<string, SessionHonorariumStatus>;
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  dikirim_ke_keuangan: "Dikirim ke Keuangan",
  diproses_keuangan: "Diproses Keuangan",
  dibayar: "Dibayar",
  locked: "Locked",
};

function formatCurrency(value: number) {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

export function KelasHonorariumTab({
  snapshot,
  sessionStatuses,
}: KelasHonorariumTabProps) {
  const statuses = Object.values(sessionStatuses);
  const paid = statuses.filter((status) => status === "paid").length;
  const submitted = statuses.filter((status) => status === "submitted").length;
  const draft = statuses.filter((status) => status === "draft").length;
  const outstanding = statuses.filter(
    (status) => status === "outstanding" || status == null,
  ).length;

  return (
    <div className="space-y-4">
      <Card className="rounded-[24px]">
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Honorarium Instruktur</CardTitle>
            <Button asChild variant="outline" size="sm">
              <Link href="/keuangan/honorarium/pengajuan">
                <Banknote className="h-4 w-4 mr-1" />
                Kelola Pengajuan
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Sudah Dibayar"
              value={paid}
              icon={CheckCircle2}
              tone="text-emerald-600"
            />
            <StatCard
              label="Dikirim/Diproses"
              value={submitted}
              icon={Send}
              tone="text-sky-600"
            />
            <StatCard
              label="Draft"
              value={draft}
              icon={FileText}
              tone="text-amber-600"
            />
            <StatCard
              label="Belum Diajukan"
              value={outstanding}
              icon={Hourglass}
              tone="text-muted-foreground"
            />
          </div>

          {snapshot ? (
            <div className="rounded-xl border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm text-muted-foreground">
                    Batch terakhir
                  </p>
                  <p className="font-medium">{snapshot.documentNumber}</p>
                  <p className="text-xs text-muted-foreground">
                    Periode {snapshot.periodStart} s.d. {snapshot.periodEnd}
                  </p>
                </div>
                <Badge variant={snapshot.status === "dibayar" ? "success" : "secondary"}>
                  {STATUS_LABELS[snapshot.status] ?? snapshot.status}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-lg font-semibold">
                  {formatCurrency(snapshot.totalAmount)}
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/keuangan/honorarium/pengajuan/${snapshot.batchId}`}
                  >
                    Lihat Batch
                  </Link>
                </Button>
              </div>
              {snapshot.perInstructor.length > 0 && (
                <div className="mt-3 grid gap-1 border-t pt-3 text-sm">
                  {snapshot.perInstructor.map((item) => (
                    <div
                      key={item.instructorId}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{item.instructorName}</span>
                      <span className="font-medium">
                        {formatCurrency(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
              Belum ada batch honorarium untuk kelas ini. Susun pengajuan dari
              menu Keuangan → Pengajuan Honorarium.
            </p>
          )}

          <p className="flex items-start gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Pengajuan, pemrosesan, dan pembayaran honorarium dilakukan di modul
            Keuangan. Halaman ini hanya menampilkan ringkasan status.
          </p>
        </CardContent>
      </Card>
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
  value: number;
  icon: typeof CheckCircle2;
  tone: string;
}) {
  return (
    <div className="rounded-xl border p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className={`h-4 w-4 ${tone}`} />
        {label}
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
