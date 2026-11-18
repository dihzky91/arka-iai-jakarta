"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Building2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  deleteInstructorBankAccount,
  upsertInstructorBankAccount,
  type InstructorBankAccountRow,
} from "@/server/actions/jadwal-otomatis/honorarium";

interface Props {
  instructorId: string;
  accounts: InstructorBankAccountRow[];
  canManage: boolean;
}

export function InstructorBankAccountsSection({
  instructorId,
  accounts,
  canManage,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [isPrimary, setIsPrimary] = useState(accounts.length === 0);
  const [notes, setNotes] = useState("");

  function handleSave() {
    if (!bankName.trim() || !accountNumber.trim() || !accountHolder.trim()) {
      toast.error("Bank, nomor rekening, dan pemilik rekening wajib diisi.");
      return;
    }
    startTransition(async () => {
      try {
        await upsertInstructorBankAccount({
          instructorId,
          bankName: bankName.trim(),
          accountNumber: accountNumber.trim(),
          accountHolder: accountHolder.trim(),
          isPrimary,
          notes: notes.trim(),
        });
        toast.success("Rekening instruktur disimpan.");
        setBankName("");
        setAccountNumber("");
        setAccountHolder("");
        setNotes("");
        setIsPrimary(false);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal menyimpan rekening.",
        );
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      try {
        const result = await deleteInstructorBankAccount(id);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("Rekening dihapus.");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal menghapus rekening.",
        );
      }
    });
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader className="border-b border-border/60">
        <CardTitle className="flex items-center gap-2 text-base">
          <Building2 className="h-4 w-4" />
          Rekening Bank Instruktur
        </CardTitle>
        <CardDescription>
          Dipakai untuk instruksi transfer honorarium ke keuangan.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-6">
        {accounts.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
            Belum ada rekening tersimpan.
          </p>
        ) : (
          <div className="divide-y rounded-xl border">
            {accounts.map((account) => (
              <div
                key={account.id}
                className="flex flex-wrap items-start justify-between gap-2 p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{account.bankName}</p>
                    {account.isPrimary && (
                      <Badge variant="secondary" className="text-[10px]">
                        Utama
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {account.accountNumber} · {account.accountHolder}
                  </p>
                  {account.notes && (
                    <p className="text-xs text-muted-foreground">
                      {account.notes}
                    </p>
                  )}
                </div>
                {canManage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(account.id)}
                    disabled={pending}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {canManage && (
          <div className="space-y-2 rounded-xl border p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Tambah rekening
            </p>
            <Input
              placeholder="Nama bank"
              value={bankName}
              onChange={(event) => setBankName(event.target.value)}
              disabled={pending}
            />
            <Input
              placeholder="Nomor rekening"
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value)}
              disabled={pending}
            />
            <Input
              placeholder="Nama pemilik rekening"
              value={accountHolder}
              onChange={(event) => setAccountHolder(event.target.value)}
              disabled={pending}
            />
            <Input
              placeholder="Catatan (opsional)"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={pending}
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={isPrimary}
                onCheckedChange={(checked) => setIsPrimary(checked === true)}
                disabled={pending}
              />
              Jadikan rekening utama
            </label>
            <Button
              className="w-full"
              size="sm"
              onClick={handleSave}
              disabled={pending}
            >
              <Plus className="h-4 w-4 mr-1" />
              Simpan Rekening
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
