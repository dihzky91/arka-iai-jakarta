import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { requireNotViewer, requirePerformanceAccess } from "@/server/lib/performance/access";
import { buildAssessmentPdf, buildAssessmentXlsx } from "@/server/lib/performance/export";
import { getAssessment, PerformanceError, recordExport } from "@/server/lib/performance/service";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

const TYPES = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: PRIVATE });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  try {
    // Guard lebih dulu: pihak tanpa akses tidak bisa membedakan record ada atau tidak.
    const actor = await requirePerformanceAccess();
    requireNotViewer(actor);
    const { id, format } = await params;
    if (format !== "pdf" && format !== "xlsx") return fail(404, "Data tidak ditemukan.");
    const data = await getAssessment(db, id);
    const body = format === "pdf" ? buildAssessmentPdf(data) : new Uint8Array(buildAssessmentXlsx(data));
    await recordExport(db, actor, id, format);
    const name = data.subjectNama.replace(/[^A-Za-z0-9]+/g, "_");
    return new NextResponse(body, {
      headers: {
        ...PRIVATE,
        "Content-Type": TYPES[format],
        "Content-Disposition": `attachment; filename="Penilaian_${name}_TW${data.period.triwulan}_${data.period.tahun}.${format}"`,
      },
    });
  } catch (error) {
    if (error instanceof PerformanceError) return fail(404, error.message);
    const message = error instanceof Error ? error.message : "";
    if (message === "Unauthorized") return fail(401, message);
    if (message === "Forbidden") return fail(403, message);
    console.error("[penilaian/export] gagal membuat dokumen");
    return fail(500, "Gagal membuat dokumen.");
  }
}
