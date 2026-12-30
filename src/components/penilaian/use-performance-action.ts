"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { PerformanceResult } from "@/server/actions/performance";

export function usePerformanceAction() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [updating, startTransition] = useTransition();

  /** `after` boleh mengembalikan URL tujuan; tanpa URL, data halaman ini dimuat ulang. */
  async function run<T>(action: () => Promise<PerformanceResult<T>>, success: string, after?: (data: T) => string | void) {
    setRunning(true);
    try {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(success);
      const href = after?.(result.data);
      // Aksi server sengaja di luar transition, dan push() tidak disusul refresh():
      // keduanya membuat halaman telat diperbarui atau macet.
      startTransition(() => {
        if (href) router.push(href);
        else router.refresh();
      });
    } catch {
      toast.error("Aksi ditolak atau gagal. Muat ulang halaman.");
    } finally {
      setRunning(false);
    }
  }

  return { pending: running || updating, run };
}
