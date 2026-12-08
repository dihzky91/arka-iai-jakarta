import type { ReactNode } from "react";
import { ClipboardList, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  title?: string;
  description: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon: Icon = ClipboardList,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex min-h-36 flex-col items-center justify-center rounded-2xl border border-dashed border-border/60 bg-muted/25 px-5 py-8 text-center",
        className,
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-background text-muted-foreground shadow-sm ring-1 ring-border/60 max-sm:relative max-sm:h-14 max-sm:w-14 max-sm:bg-primary/10 max-sm:text-primary max-sm:ring-primary/15">
        <Icon aria-hidden="true" className="h-5 w-5 max-sm:h-7 max-sm:w-7" />
        <span aria-hidden="true" className="absolute -right-1 -top-1 hidden size-3 rounded-full border-2 border-background bg-primary/50 max-sm:block" />
      </div>
      {title ? <h3 className="mt-4 text-sm font-medium text-foreground max-sm:font-semibold">{title}</h3> : null}
      <p className={cn("max-w-md text-sm leading-6 text-muted-foreground", title && "mt-1")}>
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
