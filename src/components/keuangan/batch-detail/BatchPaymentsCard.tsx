"use client";

import { useState } from "react";
import { Banknote, Download, Plus } from "lucide-react";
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
import type { HonorariumBatchDetail } from "@/server/actions/jadwal-otomatis/honorarium";
import { formatTanggalPendek } from "@/lib/utils";

function formatCurrency(value: number) {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

interface BatchPaymentsCardProps {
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
  payments,
  recaps,
  canPay,
  isPending,
  onRecordPayment,
  onExportInstructions,
}: BatchPaymentsCardProps) {
  const [instructorId, setInstructorId] = useState("__batch__");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [paidDate, setPaidDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );

  const totalPaid = payments.reduce((sum, item) => sum + item.amount, 0);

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
