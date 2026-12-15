import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { GoogleSheetsListClient } from "@/components/google-sheets/GoogleSheetsListClient";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getAccessPickerOptions } from "@/server/actions/dokumen";
import { listGoogleSheets } from "@/server/actions/googleSheets";

export const metadata: Metadata = {
  title: "Google Sheets | ARKA",
};

export default async function GoogleSheetsPage() {
  const access = await getCurrentUserAccess();
  const canView =
    access?.isSuperAdmin === true || access?.capabilities.includes("sheets:view");
  if (!canView) {
    redirect("/dashboard");
  }

  const [sheetsData, pickerOptions] = await Promise.all([
    listGoogleSheets(),
    getAccessPickerOptions(),
  ]);

  return (
    <PageWrapper
      title="Google Sheets"
      description="Daftar spreadsheet kerja lintas divisi yang terhubung dengan ARKA."
    >
      <GoogleSheetsListClient
        initialSheets={sheetsData.sheets}
        canCreate={sheetsData.canCreate}
        isGoogleAuthorized={sheetsData.isGoogleAuthorized}
        pickerOptions={pickerOptions}
      />
    </PageWrapper>
  );
}
