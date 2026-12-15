import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getGoogleSheetById } from "@/server/actions/googleSheets";
import { buildSpreadsheetDirectUrl } from "@/server/lib/google-oauth";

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

  const editorUrl = buildSpreadsheetDirectUrl(sheet.spreadsheetId);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="outline" size="icon-sm" asChild>
            <Link href="/google-sheets" aria-label="Kembali ke Daftar" title="Kembali ke Daftar">
              <ArrowLeft />
            </Link>
          </Button>
          <div className="min-w-0 break-words">
            <h1 className="text-lg font-semibold">{sheet.title}</h1>
            {sheet.description && (
              <p className="text-xs text-muted-foreground">{sheet.description}</p>
            )}
          </div>
        </div>
        <Button size="sm" asChild>
          <a href={sheet.sheetUrl} target="_blank" rel="noreferrer">
            <ExternalLink className="mr-1.5 h-4 w-4" />
            Buka di Google Sheets
          </a>
        </Button>
      </div>
      <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
        <iframe
          src={editorUrl}
          title={sheet.title}
          className="block h-[calc(100dvh-200px)] min-h-96 w-full border-0 lg:h-[calc(100dvh-180px)]"
          allowFullScreen
        />
      </div>
    </section>
  );
}
