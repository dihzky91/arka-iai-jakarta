"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  getEligibleApproversForConfig,
  getKonfigurasiCuti,
  upsertKonfigurasiCuti,
} from "@/server/actions/saldoCuti";
import type { CutiApproverOption } from "@/server/lib/cuti-approvers";

function formatApproverOption(u: CutiApproverOption): string {
  const detail = [u.jabatan, u.divisiNama].filter(Boolean).join(" · ");
  return detail ? `${u.namaLengkap} (${detail})` : u.namaLengkap;
}

interface KonfigurasiCutiFormProps {
  tahun?: number;
  onYearChange?: (tahun: number) => void;
  showYearInput?: boolean;
}

export function KonfigurasiCutiForm({
  tahun: controlledTahun,
  onYearChange,
  showYearInput = true,
}: KonfigurasiCutiFormProps) {
  const currentYear = new Date().getFullYear();
  const [internalTahun, setInternalTahun] = useState(currentYear);
  const tahun = controlledTahun ?? internalTahun;
  const setTahun = (next: number) => {
    setInternalTahun(next);
    onYearChange?.(next);
  };
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [approvers, setApprovers] = useState<CutiApproverOption[]>([]);
  const [form, setForm] = useState({
    kuotaCutiTahunan: 12,
    kuotaCutiKompensasi: 2,
    maksimalPotongCutiBersama: 2,
    jumlahTahapApproval: 2,
    labelTahap1: "Atasan Langsung / Koordinator",
    labelTahap2: "HRD / Direktur Eksekutif",
    defaultApproverTahap2Id: null as string | null,
  });

  useEffect(() => {
    getEligibleApproversForConfig()
      .then((list) => setApprovers(list))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    getKonfigurasiCuti(tahun)
      .then((config) => {
        setForm({
          kuotaCutiTahunan: config.kuotaCutiTahunan,
          kuotaCutiKompensasi: config.kuotaCutiKompensasi,
          maksimalPotongCutiBersama: config.maksimalPotongCutiBersama,
          jumlahTahapApproval: config.jumlahTahapApproval ?? 2,
          labelTahap1: config.labelTahap1 ?? "Atasan Langsung / Koordinator",
          labelTahap2: config.labelTahap2 ?? "HRD / Direktur Eksekutif",
          defaultApproverTahap2Id: config.defaultApproverTahap2Id ?? null,
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [tahun]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await upsertKonfigurasiCuti({
        tahun,
        ...form,
        defaultApproverTahap2Id:
          form.jumlahTahapApproval === 2 ? form.defaultApproverTahap2Id : null,
      });
      if (res.ok) {
        toast.success(`Konfigurasi cuti tahun ${tahun} berhasil disimpan.`);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal menyimpan konfigurasi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Konfigurasi Cuti & Alur Persetujuan</CardTitle>
        <CardDescription>
          Atur kuota default, acuan pemotongan cuti bersama, serta jumlah tahap approval
          (1 atau 2 tahap) untuk pengajuan cuti tahun {tahun}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {showYearInput && (
            <div className="space-y-2">
              <Label>Tahun</Label>
              <Input
                type="number"
                min={2020}
                max={2100}
                value={tahun}
                onChange={(e) => setTahun(Number(e.target.value))}
              />
            </div>
          )}

          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat konfigurasi...</p>
          ) : (
            <>
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-foreground">
                  Kuota & Cuti Bersama
                </h3>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Kuota Cuti Tahunan (hari)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      value={form.kuotaCutiTahunan}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          kuotaCutiTahunan: Number(e.target.value),
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Kuota Cuti Kompensasi (hari)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={10}
                      value={form.kuotaCutiKompensasi}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          kuotaCutiKompensasi: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Maksimal Potong Cuti Bersama (hari)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={12}
                    value={form.maksimalPotongCutiBersama}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        maksimalPotongCutiBersama: Number(e.target.value),
                      }))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Batas maksimal hari cuti bersama yang memotong saldo cuti tahunan.
                    Cuti bersama melebihi batas ini tetap libur tanpa mengurangi saldo.
                  </p>
                </div>
              </div>

              <Separator />

              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Alur Persetujuan (Approval Flow)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Pemohon memilih approver dari daftar akun yang memiliki izin{" "}
                    <code>cuti:approve</code>.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Jumlah Tahap Persetujuan</Label>
                  <Select
                    value={String(form.jumlahTahapApproval)}
                    onValueChange={(v) =>
                      setForm((f) => ({ ...f, jumlahTahapApproval: Number(v) }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">
                        1 Tahap (Langsung ke 1 Approver)
                      </SelectItem>
                      <SelectItem value="2">
                        2 Tahap Berjenjang (Mengetahui → Menyetujui)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Label Approver Tahap 1</Label>
                  <Input
                    value={form.labelTahap1}
                    maxLength={100}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, labelTahap1: e.target.value }))
                    }
                    placeholder="Contoh: Atasan Langsung / Koordinator"
                    required
                  />
                </div>

                {form.jumlahTahapApproval === 2 && (
                  <>
                    <div className="space-y-2">
                      <Label>Label Approver Tahap 2 (Final)</Label>
                      <Input
                        value={form.labelTahap2}
                        maxLength={100}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, labelTahap2: e.target.value }))
                        }
                        placeholder="Contoh: HRD / Direktur Eksekutif"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Kunci Approver Tahap 2 (Opsional)</Label>
                      <Select
                        value={form.defaultApproverTahap2Id ?? "none"}
                        onValueChange={(v) =>
                          setForm((f) => ({
                            ...f,
                            defaultApproverTahap2Id: v === "none" ? null : v,
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Bebas dipilih pemohon" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            Bebas dipilih pemohon (tidak dikunci)
                          </SelectItem>
                          {approvers.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              {formatApproverOption(u)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        Jika dikunci (misal ke Direktur), pengajuan cuti karyawan otomatis
                        mengarah ke akun ini di Tahap 2. Jika akun ini mengajukan cuti
                        sendiri, alurnya otomatis menjadi 1 tahap ke approver lain.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan..." : "Simpan Konfigurasi"}
              </Button>
            </>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
