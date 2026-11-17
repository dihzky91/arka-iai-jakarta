"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Check, Copy, ExternalLink, Loader2, MessageSquareShare, Send } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  sendBatchNumbersWhatsapp,
  type BatchDetailRow,
  type StaffWhatsappTarget,
} from "@/server/actions/sertifikat/nomor/batches";

interface ShareBatchNumbersDialogProps {
  batch?: BatchDetailRow;
  batches?: BatchDetailRow[];
  staffTargets: StaffWhatsappTarget[];
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

function normalizeWaMePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
}

function formatClassLabel(batch: BatchDetailRow): string {
  return batch.kelasName
    ? `${batch.kelasName} (${batch.classTypeName})`
    : `${batch.programName} Angkatan ${batch.angkatan} (${batch.classTypeName})`;
}

export function buildBatchesMessage(
  batches: BatchDetailRow[],
  mode: "template" | "numbers_only",
): string {
  if (batches.length === 0) return "";

  if (mode === "numbers_only") {
    return batches
      .flatMap((b) =>
        b.items.filter((item) => item.status === "active").map((item) => item.fullNumber),
      )
      .join("\n");
  }

  if (batches.length === 1) {
    const batch = batches[0]!;
    const activeNumbers = batch.items
      .filter((item) => item.status === "active")
      .map((item) => item.fullNumber);

    return [
      `*Nomor Sertifikat — ${formatClassLabel(batch)}*`,
      `Total: ${activeNumbers.length} nomor (${batch.firstCertificateNumber} s/d ${batch.lastCertificateNumber})`,
      "",
      activeNumbers.join("\n"),
    ].join("\n");
  }

  const totalNumbers = batches.reduce(
    (sum, b) => sum + b.items.filter((i) => i.status === "active").length,
    0,
  );

  const sections = batches.map((batch, idx) => {
    const activeNumbers = batch.items
      .filter((item) => item.status === "active")
      .map((item) => item.fullNumber);

    return [
      `*${idx + 1}. ${formatClassLabel(batch)}*`,
      `Total: ${activeNumbers.length} nomor (${batch.firstCertificateNumber} s/d ${batch.lastCertificateNumber})`,
      activeNumbers.join("\n"),
    ].join("\n");
  });

  return [
    `*Nomor Sertifikat (${batches.length} Batch · ${totalNumbers} Nomor)*`,
    "",
    sections.join("\n\n"),
  ].join("\n");
}

/**
 * Dialog template & pengiriman daftar nomor sertifikat (1 atau banyak batch) ke WhatsApp staf.
 */
export function ShareBatchNumbersDialog({
  batch,
  batches,
  staffTargets,
  disabled = false,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  hideTrigger = false,
}: ShareBatchNumbersDialogProps) {
  const resolvedBatches = useMemo(
    () => (batches && batches.length > 0 ? batches : batch ? [batch] : []),
    [batch, batches],
  );

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const [templateMode, setTemplateMode] = useState<"template" | "numbers_only">("template");
  const [message, setMessage] = useState(() =>
    buildBatchesMessage(resolvedBatches, "template"),
  );
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");
  const [recipientPhone, setRecipientPhone] = useState<string>("");
  const [recipientName, setRecipientName] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (open) {
      setMessage(buildBatchesMessage(resolvedBatches, templateMode));
      setCopied(false);
    }
  }, [open, resolvedBatches, templateMode]);

  function setOpenState(nextOpen: boolean) {
    if (!isControlled) {
      setInternalOpen(nextOpen);
    }
    controlledOnOpenChange?.(nextOpen);
  }

  function handleModeChange(mode: "template" | "numbers_only") {
    setTemplateMode(mode);
    setMessage(buildBatchesMessage(resolvedBatches, mode));
  }

  function handleSelectStaff(staffId: string) {
    if (staffId === "__manual__") {
      setSelectedStaffId("");
      setRecipientName("");
      return;
    }
    setSelectedStaffId(staffId);
    const found = staffTargets.find((s) => s.id === staffId);
    if (found) {
      setRecipientPhone(found.noHp);
      setRecipientName(found.name);
    }
  }

  async function handleCopyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast.success("Pesan nomor sertifikat berhasil disalin.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Gagal menyalin ke clipboard.");
    }
  }

  function handleOpenWaMe() {
    const normalized = normalizeWaMePhone(recipientPhone);
    if (normalized.length < 8) {
      toast.error("Masukkan nomor WhatsApp tujuan yang valid terlebih dahulu.");
      return;
    }
    const url = `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleSendViaBot() {
    if (recipientPhone.trim().length < 8) {
      toast.error("Nomor WhatsApp tujuan minimal 8 digit.");
      return;
    }
    const primaryBatchId = resolvedBatches[0]?.id;
    if (!primaryBatchId) return;

    startTransition(async () => {
      const result = await sendBatchNumbersWhatsapp({
        batchId: primaryBatchId,
        batchIds: resolvedBatches.map((b) => b.id),
        recipientPhone: recipientPhone.trim(),
        recipientName: recipientName.trim() || undefined,
        message,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(
        recipientName
          ? `Nomor sertifikat berhasil dikirim via WA ke ${recipientName}.`
          : `Nomor sertifikat berhasil dikirim via WA ke ${recipientPhone}.`,
      );
      setOpenState(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpenState}>
      {!hideTrigger ? (
        <DialogTrigger asChild>
          <Button variant="outline" disabled={disabled}>
            <MessageSquareShare className="mr-2 h-4 w-4" />
            Template / Kirim WA
          </Button>
        </DialogTrigger>
      ) : null}
      <DialogContent className="sm:max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {resolvedBatches.length > 1
              ? `Kirim / Salin ${resolvedBatches.length} Batch Nomor Sertifikat`
              : "Kirim / Salin Template Nomor Sertifikat"}
          </DialogTitle>
          <DialogDescription>
            Pilih format pesan, edit jika perlu, lalu salin atau kirim langsung ke nomor WhatsApp staf yang menginput.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 py-2 pr-1">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={templateMode === "template" ? "default" : "outline"}
              onClick={() => handleModeChange("template")}
            >
              Template Lengkap
            </Button>
            <Button
              type="button"
              size="sm"
              variant={templateMode === "numbers_only" ? "default" : "outline"}
              onClick={() => handleModeChange("numbers_only")}
            >
              Nomor Saja
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="wa-batch-message">Isi Pesan</Label>
            <Textarea
              id="wa-batch-message"
              rows={9}
              className="[field-sizing:fixed] h-52 max-h-[36vh] overflow-y-auto resize-y font-mono text-xs"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {staffTargets.length > 0 ? (
              <div className="space-y-1.5">
                <Label>Pilih Staf (opsional)</Label>
                <Select
                  value={selectedStaffId || "__manual__"}
                  onValueChange={handleSelectStaff}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Pilih staf..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__manual__">Input nomor manual</SelectItem>
                    {staffTargets.map((staff) => (
                      <SelectItem key={staff.id} value={staff.id}>
                        {staff.name} ({staff.noHp})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className={staffTargets.length > 0 ? "space-y-1.5" : "space-y-1.5 sm:col-span-2"}>
              <Label htmlFor="wa-target-phone">Nomor WhatsApp Tujuan</Label>
              <Input
                id="wa-target-phone"
                type="tel"
                placeholder="Contoh: 081234567890"
                value={recipientPhone}
                onChange={(e) => {
                  setRecipientPhone(e.target.value);
                  setSelectedStaffId("");
                }}
              />
            </div>
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={handleCopyMessage}>
            {copied ? (
              <Check className="mr-2 h-4 w-4 text-green-600" />
            ) : (
              <Copy className="mr-2 h-4 w-4" />
            )}
            {copied ? "Tersalin" : "Copy Pesan"}
          </Button>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleOpenWaMe}
              disabled={isPending}
            >
              <ExternalLink className="mr-2 h-4 w-4" />
              Buka wa.me
            </Button>
            <Button
              type="button"
              onClick={handleSendViaBot}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              Kirim via Bot WA
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
