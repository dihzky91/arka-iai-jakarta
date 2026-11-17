"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateSerialConfig } from "@/server/actions/sertifikat/nomor/classTypes";

interface SerialConfigDialogProps {
  lastSerialNumber: number;
  maxUsedSerial: number;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "ghost" | "secondary" | "link";
  triggerSize?: "default" | "sm" | "lg" | "icon";
}

/**
 * Dialog untuk mengatur nilai `last_serial_number` pada penomoran sertifikat global.
 */
export function SerialConfigDialog({
  lastSerialNumber,
  maxUsedSerial,
  triggerLabel = "Atur Serial Global",
  triggerVariant = "outline",
  triggerSize = "sm",
}: SerialConfigDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(lastSerialNumber));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setValue(String(lastSerialNumber));
      setError(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setError("Nomor serial harus berupa bilangan bulat non-negatif.");
      return;
    }

    if (parsed < maxUsedSerial) {
      setError(
        `Tidak boleh lebih kecil dari serial terbesar yang sudah digunakan (${maxUsedSerial}).`,
      );
      return;
    }

    startTransition(async () => {
      const result = await updateSerialConfig(parsed);
      if (!result.ok) {
        setError(result.error);
        toast.error(result.error);
        return;
      }

      toast.success(`Serial global terakhir diperbarui menjadi ${parsed}.`);
      setOpen(false);
      router.refresh();
    });
  }

  const parsedPreview = Number(value);
  const nextSerialPreview =
    Number.isInteger(parsedPreview) && parsedPreview >= 0
      ? parsedPreview + 1
      : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} size={triggerSize}>
          <Settings2 className="mr-1.5 h-3.5 w-3.5" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Atur Serial Global Terakhir</DialogTitle>
            <DialogDescription>
              Sesuaikan posisi serial terakhir agar batch baru melanjutkan
              penomoran dari pencatatan sebelumnya (mis. spreadsheet).
            </DialogDescription>
          </DialogHeader>

          <div className="my-4 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="serial-config-input">
                Nomor Serial Terakhir (saat ini: {lastSerialNumber})
              </Label>
              <Input
                id="serial-config-input"
                type="number"
                min={maxUsedSerial}
                step={1}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError(null);
                }}
                placeholder="Contoh: 4230"
              />
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
            </div>

            <div className="rounded-lg border border-border/60 bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
              <p>
                Batas minimum (serial tertinggi di sistem):{" "}
                <span className="font-mono font-medium text-foreground">
                  {maxUsedSerial}
                </span>
              </p>
              {nextSerialPreview !== null ? (
                <p>
                  Batch baru berikutnya akan dimulai dari serial{" "}
                  <span className="font-mono font-semibold text-foreground">
                    #{nextSerialPreview}
                  </span>
                  .
                </p>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Simpan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
