import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { InstrukturTable } from "@/components/jadwal-otomatis/InstrukturTable";
import { listInstructors } from "@/server/actions/jadwal-otomatis/instructors";
import { getCurrentUserAccess } from "@/server/actions/auth";

export const metadata: Metadata = {
  title: "Data Instruktur | ARKA",
};

export default async function Page() {
  const [access, data] = await Promise.all([
    getCurrentUserAccess(),
    listInstructors(),
  ]);

  const canManage =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_pelatihan:manage"));
  const canExport =
    Boolean(access?.isSuperAdmin) ||
    Boolean(access?.capabilities.includes("jadwal_pelatihan:export")) ||
    canManage;

  return (
    <PageWrapper
      title="Data Instruktur"
      description="Kelola data instruktur, keahlian, tarif, dan rekening pengajar."
      action={
        canManage ? (
          <Link href="/jadwal-otomatis/instruktur/buat">
            <Button>
              <Plus className="h-4 w-4" />
              Tambah Instruktur
            </Button>
          </Link>
        ) : undefined
      }
    >
      <InstrukturTable
        initialData={data}
        canManage={canManage}
        canExport={canExport}
      />
    </PageWrapper>
  );
}
