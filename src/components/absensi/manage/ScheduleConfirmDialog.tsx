"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface SchedulePreview {
  token: string;
  affected: ReadonlyArray<{
    userId: string;
    workDate: string;
    before: { checkoutExpectedAt: string | null };
    after: { checkoutExpectedAt: string | null };
    requiresConfirmation: boolean;
  }>;
}

function formatCheckout(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(value))
    : "—";
}

export function ScheduleConfirmDialog({
  preview,
  userName,
  askReason,
  isPending,
  onCancel,
  onConfirm,
}: {
  preview: SchedulePreview | null;
  userName: (userId: string) => string;
  askReason: boolean;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const changes =
    preview?.affected.filter(
      (row) =>
        row.requiresConfirmation ||
        row.before.checkoutExpectedAt !== row.after.checkoutExpectedAt,
    ) ?? [];

  return (
    <Dialog
      open={Boolean(preview)}
      onOpenChange={(open) => {
        if (!open && !isPending) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pratinjau perubahan jadwal</DialogTitle>
          <DialogDescription>
            Periksa perubahan jam pulang (WIB) sebelum menyimpan.
          </DialogDescription>
        </DialogHeader>
        {changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Tidak ada jam pulang pegawai yang berubah pada rentang pratinjau.
          </p>
        ) : (
          <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">
            {changes.map((row) => (
              <li key={`${row.userId}:${row.workDate}`}>
                {userName(row.userId)} · {row.workDate} ·{" "}
                {formatCheckout(row.before.checkoutExpectedAt)} →{" "}
                {formatCheckout(row.after.checkoutExpectedAt)}
                {row.requiresConfirmation && (
                  <span className="block font-medium">
                    Sesi terbuka memerlukan konfirmasi.
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {askReason && (
          <div className="space-y-1.5">
            <Label htmlFor="schedule-confirmation-reason">
              Alasan perubahan
            </Label>
            <Input
              id="schedule-confirmation-reason"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={isPending}>
            Batal
          </Button>
          <Button
            onClick={() => onConfirm(reason.trim())}
            disabled={isPending || (askReason && reason.trim().length < 3)}
          >
            Konfirmasi dan simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
