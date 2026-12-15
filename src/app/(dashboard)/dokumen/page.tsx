import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { DokumenRepositoryClient } from "@/components/dokumen/DokumenRepositoryClient";
import { getCurrentUserAccess } from "@/server/actions/auth";
import {
  getAccessPickerOptions,
  getDokumenDirectory,
} from "@/server/actions/dokumen";

export const metadata: Metadata = {
  title: "Repository Dokumen | ARKA",
};

export default async function DokumenPage() {
  const access = await getCurrentUserAccess();
  const canView =
    access?.isSuperAdmin === true || access?.capabilities.includes("dokumen:view");
  if (!canView) {
    redirect("/dashboard");
  }

  const [initialData, pickerOptions] = await Promise.all([
    getDokumenDirectory({ mode: "browse" }),
    getAccessPickerOptions(),
  ]);

  return (
    <PageWrapper
      title="Repository Dokumen"
      description="Penyimpanan dokumen terpusat antar divisi dengan kontrol akses per folder."
    >
      <DokumenRepositoryClient
        initialData={initialData}
        pickerOptions={pickerOptions}
      />
    </PageWrapper>
  );
}
