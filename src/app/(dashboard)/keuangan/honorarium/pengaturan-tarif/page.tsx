import type { Metadata } from "next";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { HonorariumRateRulesManager } from "@/components/keuangan/HonorariumRateRulesManager";
import { HonorariumHubTabs } from "@/components/keuangan/HonorariumHubTabs";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { listHonorariumRateRules } from "@/server/actions/jadwal-otomatis/honorarium";
import { listPrograms } from "@/server/actions/jadwal-otomatis/programs";

export const metadata: Metadata = {
  title: "Pengaturan Tarif Honorarium | Keuangan | ARKA",
};

export default async function Page() {
  const [rules, programs, access] = await Promise.all([
    listHonorariumRateRules(),
    listPrograms(),
    getCurrentUserAccess(),
  ]);

  const isSuperAdmin = access?.isSuperAdmin === true;
  const capabilities = new Set(access?.capabilities ?? []);
  const canManage =
    isSuperAdmin ||
    capabilities.has("honorarium:rate_manage") ||
    capabilities.has("jadwal_pelatihan:manage") ||
    capabilities.has("keuangan:process");

  return (
    <PageWrapper
      title="Pengaturan Tarif Honorarium"
      description="Kelola tarif standar per program, level, mode, dan periode berlaku."
    >
      <HonorariumHubTabs />
      <HonorariumRateRulesManager
        initialRules={rules}
        programs={programs.map((program) => ({
          id: program.id,
          name: program.name,
        }))}
        canManage={canManage}
      />
    </PageWrapper>
  );
}
