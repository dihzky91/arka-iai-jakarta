import type { ReactNode } from "react";

/** Di ponsel semua tombol penilaian minimal 44px, supaya tidak salah ketuk. */
export default function PenilaianLayout({ children }: { children: ReactNode }) {
  return (
    <div className="max-md:[&_[data-slot=button]]:min-h-[44px] max-md:[&_[data-slot=button][data-size=icon]]:min-w-[44px]">
      {children}
    </div>
  );
}
