import { CheckCircle2, Clock, XCircle, FileText, Ban, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ReactNode } from "react";

const tones = {
  success: { icon: CheckCircle2, className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" },
  pending: { icon: Clock, className: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" },
  rejected: { icon: XCircle, className: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300" },
  draft: { icon: FileText, className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  cancelled: { icon: Ban, className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  processing: { icon: RefreshCw, className: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300" },
} as const;

export type MobileStatusTone = keyof typeof tones;

export function MobileStatusBadge({ tone, children }: { tone?: MobileStatusTone; children: ReactNode }) {
  const style = tone ? tones[tone] : undefined;
  const Icon = style?.icon;
  return (
    <Badge variant="secondary" className={`min-w-0 max-w-[48%] shrink whitespace-normal text-left leading-tight ${style?.className ?? ""}`}>
      {Icon && <Icon aria-hidden="true" className="shrink-0" />}
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </Badge>
  );
}
