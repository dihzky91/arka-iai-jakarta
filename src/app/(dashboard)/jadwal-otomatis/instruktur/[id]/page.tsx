import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { InstrukturDetail } from "@/components/jadwal-otomatis/InstrukturDetail";
import { listInstructors } from "@/server/actions/jadwal-otomatis/instructors";
import { listExpertise, listUnavailability, listProgramMateriBlocks } from "@/server/actions/jadwal-otomatis/expertise";
import {
  getTeachingHistory,
  getInstructorAllocationSummary,
} from "@/server/actions/jadwal-otomatis/assignments";
import { listPrograms } from "@/server/actions/jadwal-otomatis/programs";
import {
  listInstructorBankAccounts,
  listInstructorRates,
} from "@/server/actions/jadwal-otomatis/honorarium";
import { getCurrentUserAccess } from "@/server/actions/auth";

interface Props { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const all = await listInstructors();
  const inst = all.find((i) => i.id === id);
  return { title: inst ? `${inst.name} | Instruktur` : "Instruktur Tidak Ditemukan" };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const [
    all,
    expertise,
    rates,
    unavailability,
    history,
    programs,
    allocationSummary,
    programBlocks,
    bankAccounts,
    access,
  ] = await Promise.all([
    listInstructors(),
    listExpertise(id),
    listInstructorRates(id),
    listUnavailability(id),
    getTeachingHistory(id),
    listPrograms(),
    getInstructorAllocationSummary(id),
    listProgramMateriBlocks(),
    listInstructorBankAccounts(id),
    getCurrentUserAccess(),
  ]);

  const instructor = all.find((i) => i.id === id);
  if (!instructor) notFound();

  const capabilities = new Set(access?.capabilities ?? []);
  const canManageBank =
    Boolean(access?.isSuperAdmin) ||
    capabilities.has("honorarium:bank_manage") ||
    capabilities.has("keuangan:pay");

  return (
    <PageWrapper title={instructor.name} description="Detail instruktur, keahlian, dan histori mengajar.">
      <div className="mb-5">
        <Button asChild variant="outline" size="sm">
          <Link href="/jadwal-otomatis/instruktur">
            <ChevronLeft className="h-4 w-4 mr-1" />
            Kembali ke Daftar Instruktur
          </Link>
        </Button>
      </div>
      <InstrukturDetail
        instructor={instructor}
        expertise={expertise}
        rates={rates}
        unavailability={unavailability}
        history={history}
        programs={programs}
        allocationSummary={allocationSummary}
        programBlocks={programBlocks}
        bankAccounts={bankAccounts}
        canManageBank={canManageBank}
      />
    </PageWrapper>
  );
}
