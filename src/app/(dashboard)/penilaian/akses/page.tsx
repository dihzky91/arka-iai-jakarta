import { notFound } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { AccessManager } from "@/components/penilaian/AccessManager";
import { PERAN_LABEL } from "@/lib/performance/labels";
import { formatWaktu } from "@/lib/performance/view";
import { db } from "@/server/db";
import { listAccess, requireAccessViewer } from "@/server/lib/performance/access-admin";

export const dynamic = "force-dynamic";

export default async function AksesPenilaianPage() {
  const viewer = await requireAccessViewer().catch(() => null);
  if (!viewer) notFound();
  const { holders, history, candidates } = await listAccess(db, viewer.canManage);

  return (
    <PageWrapper
      title="Akses Penilaian"
      description={viewer.canManage
        ? "Super admin mengatur pemegang akses. Setiap perubahan tercatat dan terlihat oleh semua pemegang akses."
        : "Daftar pemegang akses. Perubahan hanya dapat dilakukan super admin dan selalu tercatat di sini."}
      backHref="/penilaian"
    >
      <AccessManager holders={holders} candidates={candidates} canManage={viewer.canManage} />
      <section className="space-y-2">
        <h2 className="text-base font-semibold">Riwayat akses</h2>
        <ul className="space-y-1 text-sm">
          {history.map((event) => {
            const detail = event.detail as { nama: string; peran: keyof typeof PERAN_LABEL; alasan: string };
            return (
              <li key={event.id}>
                <span className="text-muted-foreground">{formatWaktu(event.createdAt)}</span>{" "}
                {event.actorNama} {event.aksi === "access_granted" ? "menunjuk" : "mencabut"} {detail.nama} sebagai{" "}
                {PERAN_LABEL[detail.peran]}. Alasan: {detail.alasan}
              </li>
            );
          })}
          {history.length === 0 && <li className="text-muted-foreground">Belum ada perubahan lewat halaman ini.</li>}
        </ul>
      </section>
    </PageWrapper>
  );
}
