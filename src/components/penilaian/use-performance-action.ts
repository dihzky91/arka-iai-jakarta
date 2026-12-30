"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import type { PerformanceResult } from "@/server/actions/performance";

export function usePerformanceAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run<T>(action: () => Promise<PerformanceResult<T>>, success: string, after?: (data: T) => void) {
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success(success);
        after?.(result.data);
        router.refresh();
      } catch {
        toast.error("Aksi ditolak atau gagal. Muat ulang halaman.");
      }
    });
  }

  return { pending, run };
}
