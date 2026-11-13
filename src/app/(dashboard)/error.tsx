"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const isForbidden =
    error.message === "Forbidden" || error.message.includes("Forbidden");

  if (isForbidden) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="flex max-w-md flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-500/10">
            <ShieldAlert className="h-8 w-8 text-amber-600 dark:text-amber-400" />
          </div>
          <h2 className="mt-5 text-xl font-semibold text-foreground">
            Akses Ditolak (403)
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Anda tidak memiliki hak akses (capability) untuk membuka halaman atau
            melakukan aksi ini. Hubungi Administrator jika Anda memerlukan akses.
          </p>
          <Button asChild className="mt-6">
            <Link href="/dashboard">Kembali ke Dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="h-8 w-8 text-destructive" />
        </div>
        <h2 className="mt-5 text-xl font-medium text-foreground">
          Terjadi Kesalahan
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Terjadi kesalahan yang tidak terduga. Silakan coba lagi.
        </p>
        <Button onClick={reset} className="mt-6 gap-2">
          <RefreshCw className="h-4 w-4" />
          Coba Lagi
        </Button>
      </div>
    </div>
  );
}
