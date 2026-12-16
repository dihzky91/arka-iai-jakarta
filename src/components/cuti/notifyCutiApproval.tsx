"use client";
import { toast } from "sonner";
import { ArkaDigitalSeal } from "./ArkaDigitalSeal";

/** Invoke only after a successful persisted approval response. */
export function notifyCutiApproval(final: boolean) {
  toast.custom(() => (
    <div role="status" className="flex w-full max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-lg">
      <ArkaDigitalSeal status={final ? "final" : "stage1"} animate className="h-24 w-24 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">{final ? "Cuti disetujui final" : "Tahap 1 disetujui"}</p>
        <p className="text-sm text-muted-foreground">{final ? "Absensi telah disinkronkan." : "Diteruskan ke approver tahap 2."}</p>
      </div>
    </div>
  ), { duration: 4500 });
}
