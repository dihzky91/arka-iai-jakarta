import { CoursePausePanel } from "@/components/jadwal-otomatis/CoursePausePanel";
import { listCoursePauses } from "@/server/actions/jadwal-otomatis/course-pauses";
import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Settings } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { KelasOtomatisTable } from "@/components/jadwal-otomatis/KelasOtomatisTable";
import { KelasRingkasan } from "@/components/jadwal-otomatis/KelasRingkasan";
import { listKelasOtomatis } from "@/server/actions/jadwal-otomatis/kelasOtomatis";
import { getCurrentUserAccess } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Kelas & Sesi | ARKA",
};

export default async function Page() {
  const [access, data, pauses] = await Promise.all([
    getCurrentUserAccess(),
    listKelasOtomatis(),
    listCoursePauses(),
  ]);

  const canManage =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_pelatihan:manage"));

  return (
    <PageWrapper
      title="Kelas & Sesi"
      description="Kelola kelas pelatihan, sesi, dan kesiapan jadwal ujian."
      action={
        canManage ? (
          <>
            <Link href="/jadwal-otomatis/master-data">
              <Button variant="outline">
                <Settings className="h-4 w-4" />
                Master Data
              </Button>
            </Link>
            <Link href="/jadwal-otomatis/buat">
              <Button>
                <Plus className="h-4 w-4" />
                Buat Kelas Baru
              </Button>
            </Link>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <KelasRingkasan classes={data} />
        <CoursePausePanel classes={data} rows={pauses} canManage={canManage} />
        <KelasOtomatisTable initialData={data} canManage={canManage} />
      </div>
    </PageWrapper>
  );
}
