"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  upsertHonorariumRateRule,
  removeHonorariumRateRule,
} from "@/server/actions/jadwal-otomatis/honorarium";
import { formatTanggalPendek } from "@/lib/utils";

type RateRule = {
  id: string;
  programId: string;
  programName: string;
  level: string;
  mode: string;
  honorPerSession: number;
  transportAmount: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  locationScope: string;
  isActive: boolean;
  notes: string | null;
};

type ProgramOption = { id: string; name: string };

interface Props {
  initialRules: RateRule[];
  programs: ProgramOption[];
  canManage: boolean;
}

const EMPTY_FORM = {
  id: "",
  programId: "",
  level: "middle",
  mode: "offline",
  honorPerSession: "",
  transportAmount: "0",
  effectiveFrom: "",
  effectiveTo: "",
  locationScope: "",
  notes: "",
  isActive: true,
};

export function HonorariumRateRulesManager({
  initialRules,
  programs,
  canManage,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState(EMPTY_FORM);

  function resetForm() {
    setForm(EMPTY_FORM);
  }

  function startEdit(rule: RateRule) {
    setForm({
      id: rule.id,
      programId: rule.programId,
      level: rule.level,
      mode: rule.mode,
      honorPerSession: String(rule.honorPerSession),
      transportAmount: String(rule.transportAmount),
      effectiveFrom: rule.effectiveFrom,
      effectiveTo: rule.effectiveTo ?? "",
      locationScope: rule.locationScope,
      notes: rule.notes ?? "",
      isActive: rule.isActive,
    });
  }

  function handleSave() {
    if (!form.programId || !form.effectiveFrom) {
      toast.error("Program dan tanggal efektif wajib diisi.");
      return;
    }
    startTransition(async () => {
      try {
        await upsertHonorariumRateRule({
          id: form.id || undefined,
          programId: form.programId,
          level: form.level as "basic" | "middle" | "senior",
          mode: form.mode as "online" | "offline",
          honorPerSession: Number(form.honorPerSession) || 0,
          transportAmount: Number(form.transportAmount) || 0,
          effectiveFrom: form.effectiveFrom,
          effectiveTo: form.effectiveTo,
          locationScope: form.locationScope,
          notes: form.notes,
          isActive: form.isActive,
        });
        toast.success(form.id ? "Tarif diperbarui." : "Tarif ditambahkan.");
        resetForm();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal menyimpan tarif.",
        );
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      try {
        await removeHonorariumRateRule(id);
        toast.success("Tarif dihapus.");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal menghapus tarif.",
        );
      }
    });
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <Card className="rounded-[20px]">
          <CardHeader className="border-b border-border">
            <CardTitle className="text-sm">
              {form.id ? "Ubah Tarif" : "Tambah Tarif"}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 pt-5 md:grid-cols-2 xl:grid-cols-4">
            <Select
              value={form.programId}
              onValueChange={(value) =>
                setForm((prev) => ({ ...prev, programId: value }))
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Program" />
              </SelectTrigger>
              <SelectContent>
                {programs.map((program) => (
                  <SelectItem key={program.id} value={program.id}>
                    {program.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={form.level}
              onValueChange={(value) =>
                setForm((prev) => ({ ...prev, level: value }))
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Level" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="basic">Basic</SelectItem>
                <SelectItem value="middle">Middle</SelectItem>
                <SelectItem value="senior">Senior</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={form.mode}
              onValueChange={(value) =>
                setForm((prev) => ({ ...prev, mode: value }))
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="offline">Offline</SelectItem>
                <SelectItem value="online">Online</SelectItem>
              </SelectContent>
            </Select>
            <Input
              placeholder="Honor per sesi"
              type="number"
              value={form.honorPerSession}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  honorPerSession: event.target.value,
                }))
              }
            />
            <Input
              placeholder="Transport"
              type="number"
              value={form.transportAmount}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  transportAmount: event.target.value,
                }))
              }
            />
            <Input
              type="date"
              value={form.effectiveFrom}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  effectiveFrom: event.target.value,
                }))
              }
            />
            <Input
              type="date"
              value={form.effectiveTo}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  effectiveTo: event.target.value,
                }))
              }
            />
            <Input
              placeholder="Scope lokasi (opsional)"
              value={form.locationScope}
              onChange={(event) =>
                setForm((prev) => ({
                  ...prev,
                  locationScope: event.target.value,
                }))
              }
            />
            <Input
              className="md:col-span-2 xl:col-span-3"
              placeholder="Catatan (opsional)"
              value={form.notes}
              onChange={(event) =>
                setForm((prev) => ({ ...prev, notes: event.target.value }))
              }
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={form.isActive}
                onCheckedChange={(checked) =>
                  setForm((prev) => ({ ...prev, isActive: checked === true }))
                }
              />
              Aktif
            </label>
            <div className="flex gap-2 md:col-span-2 xl:col-span-4">
              <Button onClick={handleSave} disabled={pending}>
                <Plus className="mr-1 h-4 w-4" />
                {form.id ? "Simpan Perubahan" : "Tambah Tarif"}
              </Button>
              {form.id && (
                <Button variant="ghost" onClick={resetForm} disabled={pending}>
                  Batal
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="rounded-[20px]">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-4 py-3">Program</th>
                  <th className="px-4 py-3">Level</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Honor</th>
                  <th className="px-4 py-3">Transport</th>
                  <th className="px-4 py-3">Efektif</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {initialRules.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-muted-foreground"
                    >
                      Belum ada tarif.
                    </td>
                  </tr>
                ) : (
                  initialRules.map((rule) => (
                    <tr key={rule.id} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">
                        {rule.programName}
                      </td>
                      <td className="px-4 py-3 capitalize">{rule.level}</td>
                      <td className="px-4 py-3 capitalize">{rule.mode}</td>
                      <td className="px-4 py-3">
                        Rp {rule.honorPerSession.toLocaleString("id-ID")}
                      </td>
                      <td className="px-4 py-3">
                        Rp {rule.transportAmount.toLocaleString("id-ID")}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatTanggalPendek(rule.effectiveFrom)}
                        {rule.effectiveTo
                          ? ` – ${formatTanggalPendek(rule.effectiveTo)}`
                          : " –" }
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={rule.isActive ? "secondary" : "outline"}>
                          {rule.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {canManage && (
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => startEdit(rule)}
                              disabled={pending}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleDelete(rule.id)}
                              disabled={pending}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
