"use client";

import {
  CheckCircle2,
  Clock,
  XCircle,
  Ban,
  ArrowRight,
  UserCheck,
} from "lucide-react";
import { APP_TIME_ZONE } from "@/lib/utils";
import type { CutiApprovalStepInfo, CutiRow } from "@/server/actions/cuti";
import { STEP_STATUS_LABEL } from "@/lib/cuti-utils";

function formatShortDateTime(date: Date | string | null): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  return (
    d.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      timeZone: APP_TIME_ZONE,
    }) +
    ", " +
    d.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: APP_TIME_ZONE,
    })
  );
}

function StepIcon({
  status,
  isActive,
}: {
  status: CutiApprovalStepInfo["status"];
  isActive: boolean;
}) {
  if (status === "disetujui") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />;
  }
  if (status === "ditolak") {
    return <XCircle className="h-4 w-4 shrink-0 text-red-600" />;
  }
  if (status === "dibatalkan") {
    return <Ban className="h-4 w-4 shrink-0 text-amber-600" />;
  }
  return (
    <Clock
      className={`h-4 w-4 shrink-0 ${
        isActive ? "text-blue-600" : "text-muted-foreground/60"
      }`}
    />
  );
}

/**
 * Tampilan ringkas alur approval untuk kolom tabel.
 */
export function CutiApprovalCompact({ row }: { row: CutiRow }) {
  if (row.steps.length === 0) {
    if (row.namaApproverFinal) {
      return (
        <div className="flex items-center gap-1.5 text-xs">
          <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="truncate font-medium">{row.namaApproverFinal}</span>
        </div>
      );
    }
    return (
      <span className="text-xs text-muted-foreground">
        Menunggu approval admin
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      {row.steps.map((step, idx) => {
        const isActive =
          row.status === "diajukan" &&
          step.status === "menunggu" &&
          step.stepOrder === row.currentStep;

        return (
          <div key={step.id} className="flex items-center gap-1">
            {idx > 0 && (
              <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground/60" />
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${
                step.status === "disetujui"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : step.status === "ditolak"
                    ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    : isActive
                      ? "border-blue-200 bg-blue-50 font-medium text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300"
                      : "border-border/60 bg-muted/40 text-muted-foreground"
              }`}
              title={`${step.stepLabel}: ${step.approverNama} (${STEP_STATUS_LABEL[step.status] ?? step.status})`}
            >
              <StepIcon status={step.status} isActive={isActive} />
              <span className="max-w-[115px] truncate">{step.approverNama}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Stepper vertikal lengkap untuk Detail Dialog.
 */
export function CutiApprovalTimeline({ row }: { row: CutiRow }) {
  return (
    <div className="space-y-3">
      {/* Langkah 0: Pengajuan */}
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <UserCheck className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-foreground">
              Diajukan oleh {row.namaUser ?? "Karyawan"}
            </p>
            {row.createdAt && (
              <span className="text-xs text-muted-foreground">
                {formatShortDateTime(row.createdAt)}
              </span>
            )}
          </div>
          {(row.jabatanUser || row.divisiNama) && (
            <p className="text-xs text-muted-foreground">
              {[row.jabatanUser, row.divisiNama].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      </div>

      {/* Langkah Approval */}
      {row.steps.length > 0 ? (
        row.steps.map((step) => {
          const isActive =
            row.status === "diajukan" &&
            step.status === "menunggu" &&
            step.stepOrder === row.currentStep;

          return (
            <div key={step.id} className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  step.status === "disetujui"
                    ? "bg-emerald-100 dark:bg-emerald-950/60"
                    : step.status === "ditolak"
                      ? "bg-red-100 dark:bg-red-950/60"
                      : isActive
                        ? "bg-blue-100 dark:bg-blue-950/60"
                        : "bg-muted"
                }`}
              >
                <StepIcon status={step.status} isActive={isActive} />
              </div>
              <div className="min-w-0 flex-1 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-medium text-muted-foreground">
                      Tahap {step.stepOrder}: {step.stepLabel}
                    </span>
                    <p className="font-medium text-foreground">
                      {step.approverNama}
                      {step.approverJabatan && (
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          ({step.approverJabatan})
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        step.status === "disetujui"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : step.status === "ditolak"
                            ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                            : step.status === "dibatalkan"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : isActive
                                ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                                : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {isActive
                        ? "Menunggu Persetujuan"
                        : STEP_STATUS_LABEL[step.status] ?? step.status}
                    </span>
                    {step.actedAt && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {formatShortDateTime(step.actedAt)}
                      </p>
                    )}
                  </div>
                </div>
                {step.catatan && (
                  <p className="mt-1.5 rounded bg-background/80 px-2 py-1 text-xs text-muted-foreground">
                    Catatan: {step.catatan}
                  </p>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <div className="flex-1 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-xs text-muted-foreground">
            {row.namaApproverFinal
              ? `Diproses oleh ${row.namaApproverFinal}${row.approvedAt ? ` (${formatShortDateTime(row.approvedAt)})` : ""}`
              : "Pengajuan lama (tanpa penetapan approver spesifik) — dapat diproses oleh approver/admin."}
          </div>
        </div>
      )}

      {/* Jika dibatalkan */}
      {row.status === "dibatalkan" && (
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/60">
            <Ban className="h-3.5 w-3.5 text-amber-600" />
          </div>
          <div className="flex-1 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-medium">
              Dibatalkan{row.namaCancelledBy ? ` oleh ${row.namaCancelledBy}` : ""}
              {row.cancelledAt ? ` · ${formatShortDateTime(row.cancelledAt)}` : ""}
            </p>
            {row.cancelledReason && (
              <p className="mt-1">Alasan: {row.cancelledReason}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
