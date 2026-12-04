"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Download, ExternalLink, Plus, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  uploadHonorariumPaymentProof,
  type HonorariumBatchDetail,
} from "@/server/actions/jadwal-otomatis/honorarium";
import { formatTanggalPendek } from "@/lib/utils";
import { tryDirectHostedUpload } from "@/lib/storage/client-upload";

function formatCurrency(value: number) {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

interface BatchPaymentsCardProps {
  batchId: string;
  payments: HonorariumBatchDetail["payments"];
  recaps: HonorariumBatchDetail["recaps"];
  canPay: boolean;
  isPending: boolean;
  onRecordPayment: (data: {
    instructorId?: string;
    amount: number;
    paymentReference: string;
    paidDate: string;
  }) => void;
  onExportInstructions: () => void;
}

export function BatchPaymentsCard({
  batchId,
  payments,
  recaps,
  canPay,
  isPending,
  onRecordPayment,
  onExportInstructions,
}: BatchPaymentsCardProps) {
  const router = useRouter();
  const [proofPending, startProofTransition] = useTransition();
  const [instructorId, setInstructorId] = useState("__batch__");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [paidDate, setPaidDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );

  const totalPaid = payments.reduce((sum, item) => sum + item.amount, 0);

  function handleProofUpload(paymentId: string, file: File) {
    startProofTransition(async () => {
      try {
        const direct = await tryDirectHostedUpload({
          file,
          folder: `honorarium/payment-proofs/${batchId}`,
        });
        if (direct) {
          await uploadHonorariumPaymentProof({
            batchId,
            paymentId,
            fileName: direct.fileName,
            contentType: direct.contentType,
            preUploaded: {
              key: direct.key,
              url: direct.url,
              size: direct.size,
            },
          });
        } else {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              typeof reader.result === "string"
                ? resolve(reader.result)
                : reject(new Error("Gagal membaca file."));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          });
          await uploadHonorariumPaymentProof({
            batchId,
            paymentId,
            fileName: file.name,
            contentType: file.type || "application/octet-stream",
            dataUrl,
          });
        }
        toast.success("Bukti pembayaran diunggah.");
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Gagal upload bukti pembayaran.",
        );
      }
    });
  }

  function handleSubmit() {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return;
    if (!reference.trim()) return;
    onRecordPayment({
      instructorId:
        instructorId === "__batch__" ? undefined : instructorId,
      amount: parsedAmount,
      paymentReference: reference.trim(),
      paidDate,
    });
    setAmount("");
    setReference("");
    setInstructorId("__batch__");
  }

  return (
    <div>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Pembayaran</CardTitle>
        <Button
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={onExportInstructions}
        >
          <Download className="h-4 w-4 mr-1" />
          Instruksi Transfer
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3">
          <div className="flex items-center gap-2 text-sm">
            <Banknote className="h-4 w-4 text-muted-foreground" />
            Total tercatat
          </div>
          <p className="font-semibold">{formatCurrency(totalPaid)}</p>
        </div>

        {payments.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
            Belum ada pembayaran tercatat.
          </p>
        ) : (
          <div className="divide-y rounded-xl border">
            {payments.map((payment) => (
              <div
                key={payment.id}
                className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {payment.instructorName ?? "Seluruh batch"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {payment.paymentReference} ·{" "}
                    {formatTanggalPendek(payment.paidDate)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {payment.proofUrl ? (
                      <a
                        href={payment.proofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {payment.proofFileName ?? "Lihat bukti"}
                      </a>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Belum ada bukti
                      </span>
                    )}
                    {canPay && (
                      <label
                        className={`inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground ${
                          proofPending ? "pointer-events-none opacity-50" : ""
                        }`}
                      >
                        <Upload className="h-3 w-3" />
                        Upload bukti
                        <input
                          type="file"
                          className="hidden"
                          accept="image/*,application/pdf"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) handleProofUpload(payment.id, file);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
                <Badge variant="secondary">
                  {formatCurrency(payment.amount)}
                </Badge>
              </div>
            ))}
          </div>
        )}

        {canPay && (
          <div className="space-y-2 rounded-xl border p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Catat transfer
            </p>
            <Select value={instructorId} onValueChange={setInstructorId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__batch__">Seluruh batch</SelectItem>
                {recaps.map((recap) => (
                  <SelectItem key={recap.instructorId} value={recap.instructorId}>
                    {recap.instructorName} · {formatCurrency(recap.netAmount)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="number"
              inputMode="decimal"
              placeholder="Nominal transfer"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={isPending}
            />
            <Input
              placeholder="Referensi transfer"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              disabled={isPending}
            />
            <Input
              type="date"
              value={paidDate}
              onChange={(event) => setPaidDate(event.target.value)}
              disabled={isPending}
            />
            <Button
              className="w-full"
              size="sm"
              onClick={handleSubmit}
              disabled={
                isPending ||
                !reference.trim() ||
                !Number.isFinite(Number(amount)) ||
                Number(amount) <= 0
              }
            >
              <Plus className="h-4 w-4 mr-1" />
              Catat Transfer
            </Button>
          </div>
        )}
      </CardContent>
    </div>
  );
}
