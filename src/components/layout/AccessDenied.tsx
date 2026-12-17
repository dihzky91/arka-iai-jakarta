import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AccessDenied() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="flex max-w-md flex-col items-center text-center">
        <ShieldAlert className="h-10 w-10 text-amber-500" aria-hidden="true" />
        <h2 className="mt-4 text-xl font-semibold">Akses Ditolak</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Anda tidak memiliki hak akses untuk membuka halaman ini. Hubungi Administrator jika memerlukan akses.
        </p>
        <Button asChild className="mt-6"><Link href="/dashboard">Kembali ke Dashboard</Link></Button>
      </div>
    </div>
  );
}
