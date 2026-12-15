import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { Button } from "@/components/ui/button";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getGoogleSheetById } from "@/server/actions/googleSheets";
import { buildSpreadsheetEmbedUrl } from "@/server/lib/google-oauth";

export const metadata: Metadata = {
  title: "Editor Google Sheets | ARKA",
};

export default async function GoogleSheetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const access = await getCurrentUserAccess();
  const canView =
    access?.isSuperAdmin === true || access?.capabilities.includes("sheets:view");
  if (!canView) {
    redirect("/dashboard");
  }

  const { id } = await params;
  const sheet = await getGoogleSheetById(id);
  if (!sheet) {
    notFound();
  }

  const embedUrl = buildSpreadsheetEmbedUrl(sheet.spreadsheetId);

  return (
    <PageWrapper
      title={sheet.title}
      description={sheet.description || "Google Spreadsheet terintegrasi"}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/google-sheets">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Kembali ke Daftar
            </Link>
          </Button>
          <Button size="sm" asChild>
            <a href={sheet.sheetUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1.5 h-4 w-4" />
              Buka di Google Sheets
            </a>
          </Button>
        </div>

        <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
          <iframe
            src={embedUrl}
            title={sheet.title}
            className="h-[calc(100dvh-230px)] min-h-[520px] w-full border-0"
            allowFullScreen
          />
        </div>
      </div>
    </PageWrapper>
  );
}
