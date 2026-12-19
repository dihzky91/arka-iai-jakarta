import type { Metadata } from "next";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { isForbiddenError } from "@/lib/forbidden-error";
import { SuratKeluarManager } from "@/components/surat-keluar/SuratKeluarManager";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import {
  getSuratKeluarArchiveRow,
  listSuratKeluar,
  listPejabatAktif,
  listDivisiOptions,
} from "@/server/actions/suratKeluar";

export const metadata: Metadata = {
  title: "Arsip Surat Keluar | ARKA",
};

type PageProps = {
  searchParams: Promise<{ jenis?: string; surat?: string }>;
};

export default async function Page({ searchParams }: PageProps) {
  const sp = await searchParams;
  let loaded: [
    Awaited<ReturnType<typeof getSession>>,
    Awaited<ReturnType<typeof getCurrentUserAccess>>,
    Awaited<ReturnType<typeof listSuratKeluar>>,
    Awaited<ReturnType<typeof listPejabatAktif>>,
    Awaited<ReturnType<typeof listDivisiOptions>>,
    Awaited<ReturnType<typeof getSuratKeluarArchiveRow>> | null,
  ];
  try {
    loaded = await Promise.all([
      getSession(),
      getCurrentUserAccess(),
      listSuratKeluar(),
      listPejabatAktif(),
      listDivisiOptions(),
      sp.surat ? getSuratKeluarArchiveRow(sp.surat) : null,
    ]);
  } catch (error) {
    if (isForbiddenError(error)) return <AccessDenied />;
    throw error;
  }
  const [session, access, data, pejabatList, divisiList, selectedSurat] = loaded;

  const role = access?.isSuperAdmin
    ? "admin"
    : (access?.role ?? (session?.user as { role?: string } | undefined)?.role ?? null);

  return (
    <PageWrapper
      title="Arsip Surat Keluar"
      description="Pengelolaan surat keluar dari draft hingga arsip."
    >
      <SuratKeluarManager
        key={selectedSurat?.id}
        initialData={data}
        selectedSurat={selectedSurat}
        pejabatList={pejabatList}
        divisiList={divisiList}
        role={role}
        defaultJenisFilter={sp.jenis}
      />
    </PageWrapper>
  );
}
