"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERAN_LABEL } from "@/lib/performance/labels";
import { assignPerformanceAccess, revokePerformanceAccess } from "@/server/actions/performance-access";
import { ConfirmDialog, type ConfirmState } from "./ConfirmDialog";
import { usePerformanceAction } from "./use-performance-action";

type Peran = keyof typeof PERAN_LABEL;
const PERAN = Object.keys(PERAN_LABEL) as Peran[];

export function AccessManager({
  holders,
  candidates,
  canManage,
}: {
  holders: { userId: string; peran: Peran; nama: string }[];
  candidates: { id: string; nama: string; accountKind: string; isSuperAdmin: boolean | null }[];
  canManage: boolean;
}) {
  const { pending, run } = usePerformanceAction();
  const [peran, setPeran] = useState<Peran>("penilai");
  const [userId, setUserId] = useState("");
  const [alasan, setAlasan] = useState("");
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const held = new Set(holders.map((holder) => holder.userId));
  const options = candidates.filter((user) =>
    !held.has(user.id) && (peran === "pemantau" ? user.isSuperAdmin : ["employee", "test"].includes(user.accountKind)));
  const reasonReady = alasan.trim().length >= 5;
  const reset = () => {
    setUserId("");
    setAlasan("");
  };

  const assign = () => {
    const nama = candidates.find((user) => user.id === userId)?.nama;
    const current = peran === "pemantau" ? undefined : holders.find((holder) => holder.peran === peran);
    const description = `Tunjuk ${nama} sebagai ${PERAN_LABEL[peran]}?${current ? ` Akses ${current.nama} akan dicabut.` : ""}`;
    setConfirmState({
      title: "Ubah akses",
      description,
      confirmLabel: "Tunjuk",
      onConfirm: () => run(() => assignPerformanceAccess({ peran, userId, alasan }), "Akses diperbarui.", reset),
    });
  };
  const revoke = (holder: (typeof holders)[number]) => {
    setConfirmState({
      title: "Cabut akses",
      description: `Cabut akses ${holder.nama} sebagai ${PERAN_LABEL[holder.peran]}?`,
      confirmLabel: "Cabut",
      destructive: true,
      onConfirm: () => run(() => revokePerformanceAccess({ userId: holder.userId, alasan }), "Akses dicabut.", reset),
    });
  };

  return (
    <>
      <ul className="divide-y rounded-xl border text-sm">
        {PERAN.map((key) => {
          const own = holders.filter((holder) => holder.peran === key);
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <p className="font-medium">{PERAN_LABEL[key]}</p>
              <div className="flex flex-col items-end gap-2">
                {own.length === 0 && <span className="text-muted-foreground">Belum ditunjuk</span>}
                {own.map((holder) => (
                  <div key={holder.userId} className="flex items-center gap-3">
                    <span>{holder.nama}</span>
                    {canManage && (
                      <Button size="sm" variant="outline" disabled={pending || !reasonReady}
                        aria-label={`Cabut ${holder.nama}`} onClick={() => revoke(holder)}>
                        Cabut
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {canManage && (
        <div className="space-y-3 rounded-xl border p-4">
          <h2 className="text-base font-semibold">Ubah akses</h2>
          <div className="space-y-1">
            <Label htmlFor="alasan-akses">Alasan (wajib, juga untuk mencabut)</Label>
            <Input id="alasan-akses" maxLength={2000} value={alasan} onChange={(event) => setAlasan(event.target.value)} />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>Peran</Label>
              <Select value={peran} onValueChange={(value) => { setPeran(value as Peran); setUserId(""); }}>
                <SelectTrigger className="w-56" aria-label="Peran"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PERAN.map((key) => <SelectItem key={key} value={key}>{PERAN_LABEL[key]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Akun</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger className="w-72" aria-label="Akun"><SelectValue placeholder="Pilih akun" /></SelectTrigger>
                <SelectContent>
                  {options.map((user) => (
                    <SelectItem key={user.id} value={user.id}>{user.nama}{user.accountKind === "test" ? " (akun uji)" : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button disabled={pending || !userId || !reasonReady} onClick={assign}>Tunjuk</Button>
          </div>
        </div>
      )}
      <ConfirmDialog state={confirmState} onClose={() => setConfirmState(null)} />
    </>
  );
}
