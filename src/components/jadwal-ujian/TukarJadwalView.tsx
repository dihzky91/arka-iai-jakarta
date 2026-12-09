"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Check,
  Lock,
  Loader2,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  createTukarJadwalRequest,
  respondTukarJadwalRequest,
  updateTukarJadwalMandatoryCc,
  type ScheduleOption,
  type TukarJadwalRow,
  type TukarJadwalTipe,
  type UserSimpleOption,
} from "@/server/actions/jadwal-ujian/tukarJadwal";

const STATUS_BADGE: Record<
  TukarJadwalRow["status"],
  { label: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  menunggu_konfirmasi: { label: "Menunggu Konfirmasi", variant: "outline" },
  disetujui: { label: "Disetujui & Jadwal Berubah", variant: "default" },
  ditolak: { label: "Ditolak", variant: "destructive" },
  dibatalkan: { label: "Dibatalkan", variant: "secondary" },
};

export function TukarJadwalView({
  currentUserId,
  canManageConfig,
  users,
  mandatoryCcIds,
  schedules,
  requests,
}: {
  currentUserId: string;
  canManageConfig: boolean;
  users: UserSimpleOption[];
  mandatoryCcIds: string[];
  schedules: ScheduleOption[];
  requests: TukarJadwalRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [tipe, setTipe] = useState<TukarJadwalTipe>("admin_jaga");
  const [jadwalAsalId, setJadwalAsalId] = useState("");
  const [targetUserId, setTargetUserId] = useState("");
  const [jadwalTujuanId, setJadwalTujuanId] = useState("");
  const [alasan, setAlasan] = useState("");
  const [extraCcIds, setExtraCcIds] = useState<string[]>([]);

  // Pengaturan CC Mandatory (untuk admin)
  const [showMandatoryConfig, setShowMandatoryConfig] = useState(false);
  const [editMandatoryIds, setEditMandatoryIds] = useState<string[]>(mandatoryCcIds);

  const userMap = useMemo(
    () => new Map(users.map((u) => [u.id, u.namaLengkap])),
    [users],
  );

  const mySchedules = useMemo(
    () =>
      schedules.filter(
        (s) => s.tipe === tipe && s.ownerUserId === currentUserId,
      ),
    [schedules, tipe, currentUserId],
  );

  const targetSchedules = useMemo(
    () =>
      schedules.filter(
        (s) => s.tipe === tipe && s.ownerUserId === targetUserId,
      ),
    [schedules, tipe, targetUserId],
  );

  const colleagueOptions = useMemo(
    () => users.filter((u) => u.id !== currentUserId),
    [users, currentUserId],
  );

  const availableExtraCc = useMemo(() => {
    const locked = new Set([...mandatoryCcIds, ...extraCcIds, currentUserId]);
    return users.filter((u) => !locked.has(u.id));
  }, [users, mandatoryCcIds, extraCcIds, currentUserId]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const asal = mySchedules.find((s) => s.id === jadwalAsalId);
    if (!asal) {
      toast.error("Pilih jadwal Anda yang ingin ditukar.");
      return;
    }
    if (!targetUserId) {
      toast.error("Pilih rekan pengganti.");
      return;
    }
    const tujuan = targetSchedules.find((s) => s.id === jadwalTujuanId);

    startTransition(async () => {
      const res = await createTukarJadwalRequest({
        tipe,
        jadwalAsalId: asal.id,
        jadwalAsalLabel: asal.label,
        jadwalTujuanId: tujuan?.id ?? null,
        jadwalTujuanLabel: tujuan?.label ?? null,
        targetUserId,
        alasan,
        ccUserIds: extraCcIds,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Permintaan tukar jadwal dikirim. Menunggu konfirmasi rekan pengganti.");
      setJadwalAsalId("");
      setTargetUserId("");
      setJadwalTujuanId("");
      setAlasan("");
      setExtraCcIds([]);
      router.refresh();
    });
  }

  function handleRespond(id: string, action: "approve" | "reject") {
    startTransition(async () => {
      const res = await respondTukarJadwalRequest({ id, action });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        action === "approve"
          ? "Tukar jadwal disetujui! Jadwal di sistem otomatis diperbarui."
          : "Permintaan tukar jadwal ditolak.",
      );
      router.refresh();
    });
  }

  function handleSaveMandatoryCc() {
    startTransition(async () => {
      const res = await updateTukarJadwalMandatoryCc(editMandatoryIds);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Daftar CC Mandatory berhasil diperbarui.");
      setShowMandatoryConfig(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {canManageConfig && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowMandatoryConfig((v) => !v)}
          >
            <Settings2 className="mr-1.5 h-4 w-4" />
            Atur CC Mandatory ({mandatoryCcIds.length})
          </Button>
        </div>
      )}

      {canManageConfig && showMandatoryConfig && (
        <Card className="rounded-[24px] border-primary/30">
          <CardHeader>
            <CardTitle className="text-base">Pengaturan CC Mandatory Tukar Jadwal</CardTitle>
            <CardDescription>
              User di bawah ini akan otomatis masuk CC dan tidak dapat dihapus pada setiap pengajuan tukar jadwal (misal: Lydia &amp; Stevani).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select
              value=""
              onValueChange={(uid) => {
                if (!uid || editMandatoryIds.includes(uid)) return;
                setEditMandatoryIds((prev) => [...prev, uid]);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Tambah user ke CC Mandatory..." />
              </SelectTrigger>
              <SelectContent>
                {users
                  .filter((u) => !editMandatoryIds.includes(u.id))
                  .map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.namaLengkap}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>

            <div className="flex flex-wrap gap-1.5">
              {editMandatoryIds.map((uid) => (
                <Badge key={uid} variant="default" className="flex items-center gap-1 pr-1">
                  <Lock className="h-3 w-3" />
                  <span>{userMap.get(uid) ?? uid}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditMandatoryIds((prev) => prev.filter((id) => id !== uid))
                    }
                    className="rounded-full p-0.5 hover:bg-primary-foreground/20"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>

            <div className="flex gap-2 pt-1">
              <Button size="sm" onClick={handleSaveMandatoryCc} disabled={pending}>
                Simpan CC Mandatory
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditMandatoryIds(mandatoryCcIds);
                  setShowMandatoryConfig(false);
                }}
              >
                Batal
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Form Ajukan Tukar Jadwal */}
      <Card className="rounded-[24px] max-md:gap-4 max-md:rounded-2xl max-md:py-4">
        <CardHeader className="max-md:px-4">
          <CardTitle className="flex items-center gap-2 max-md:text-base max-md:leading-tight">
            <ArrowLeftRight className="h-5 w-5 text-primary" />
            Ajukan Tukar Jadwal
          </CardTitle>
          <CardDescription className="max-md:text-xs max-md:leading-relaxed">
            Setelah rekan pengganti menekan Setuju, jadwal Admin Jaga / Pengawas Ujian di sistem akan otomatis berubah.
          </CardDescription>
        </CardHeader>
        <CardContent className="max-md:px-4">
          <form onSubmit={handleSubmit} className="space-y-4 max-md:space-y-3">
            <div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label>Jenis Jadwal</Label>
                <Select
                  value={tipe}
                  onValueChange={(v) => {
                    setTipe(v as TukarJadwalTipe);
                    setJadwalAsalId("");
                    setJadwalTujuanId("");
                  }}
                >
                  <SelectTrigger className="max-md:w-full max-md:min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin_jaga">Jadwal Admin Jaga</SelectItem>
                    <SelectItem value="pengawas_ujian">Jadwal Pengawas Ujian</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label>Rekan Pengganti</Label>
                <Select
                  value={targetUserId}
                  onValueChange={(v) => {
                    setTargetUserId(v);
                    setJadwalTujuanId("");
                  }}
                >
                  <SelectTrigger className="max-md:w-full max-md:min-w-0">
                    <SelectValue placeholder="Pilih rekan pengganti..." />
                  </SelectTrigger>
                  <SelectContent>
                    {colleagueOptions.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.namaLengkap}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label>Jadwal Anda yang Ingin Ditukar</Label>
                <Select value={jadwalAsalId} onValueChange={setJadwalAsalId}>
                  <SelectTrigger className="max-md:w-full max-md:min-w-0">
                    <SelectValue placeholder="Pilih jadwal Anda..." />
                  </SelectTrigger>
                  <SelectContent>
                    {mySchedules.length === 0 ? (
                      <SelectItem value="__none" disabled>
                        Tidak ada jadwal mendatang milik Anda
                      </SelectItem>
                    ) : (
                      mySchedules.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.label}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label>Jadwal Rekan (Opsional — jika tukar silang)</Label>
                <Select
                  value={jadwalTujuanId || "__takeover"}
                  onValueChange={(v) =>
                    setJadwalTujuanId(v === "__takeover" ? "" : v)
                  }
                  disabled={!targetUserId}
                >
                  <SelectTrigger className="max-md:w-full max-md:min-w-0">
                    <SelectValue placeholder="Hanya gantikan jadwal saya (tanpa tukar balik)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__takeover">
                      Hanya gantikan jadwal saya (tanpa tukar balik)
                    </SelectItem>
                    {targetSchedules.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <Label>Alasan / Catatan (Opsional)</Label>
              <Textarea
                className="max-md:resize-y max-md:text-sm"
                rows={2}
                placeholder="Contoh: Ada keperluan keluarga, sudah koordinasi via WA..."
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
              />
            </div>

            {/* CC Mandatory + CC Tambahan */}
            <div className="space-y-2 rounded-xl border border-border/60 p-3.5 max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:px-0 max-md:pb-0">
              <Label className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-primary" />
                CC Notifikasi
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {mandatoryCcIds.map((uid) => (
                  <Badge key={uid} variant="default" className="flex items-center gap-1">
                    <Lock className="h-3 w-3" />
                    <span>{userMap.get(uid) ?? uid} (Wajib)</span>
                  </Badge>
                ))}
                {extraCcIds.map((uid) => (
                  <Badge key={uid} variant="secondary" className="flex items-center gap-1 pr-1">
                    <span>{userMap.get(uid) ?? uid}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setExtraCcIds((prev) => prev.filter((id) => id !== uid))
                      }
                      className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
              <Select
                value=""
                onValueChange={(uid) => {
                  if (!uid) return;
                  setExtraCcIds((prev) =>
                    prev.includes(uid) ? prev : [...prev, uid],
                  );
                }}
              >
                <SelectTrigger className="mt-1 max-md:w-full max-md:min-w-0">
                  <SelectValue placeholder="Tambah CC tambahan (opsional)..." />
                </SelectTrigger>
                <SelectContent>
                  {availableExtraCc.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.namaLengkap}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button type="submit" disabled={pending} className="max-md:w-full">
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Kirim Permintaan Tukar Jadwal
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Daftar Permintaan Tukar Jadwal */}
      <Card className="rounded-[24px]">
        <CardHeader>
          <CardTitle>Riwayat &amp; Konfirmasi Tukar Jadwal</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              Belum ada permintaan tukar jadwal.
            </p>
          ) : (
            requests.map((req) => {
              const badge = STATUS_BADGE[req.status];
              const canRespond =
                req.status === "menunggu_konfirmasi" &&
                req.targetUserId === currentUserId;

              return (
                <div
                  key={req.id}
                  className="rounded-xl border border-border/70 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {req.tipe === "admin_jaga" ? "Admin Jaga" : "Pengawas Ujian"}
                      </Badge>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {new Date(req.createdAt).toLocaleString("id-ID")}
                    </span>
                  </div>

                  <p className="text-sm">
                    <span className="font-medium">{req.pemohonNama}</span>{" "}
                    &rarr;{" "}
                    <span className="font-medium">{req.targetNama}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Jadwal: <span className="text-foreground">{req.jadwalAsalLabel}</span>
                    {req.jadwalTujuanLabel ? (
                      <>
                        {" "}
                        &harr;{" "}
                        <span className="text-foreground">{req.jadwalTujuanLabel}</span>
                      </>
                    ) : null}
                  </p>
                  {req.alasan && (
                    <p className="text-xs text-muted-foreground">
                      Alasan: {req.alasan}
                    </p>
                  )}
                  {req.ccNames.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      CC: {req.ccNames.join(", ")}
                    </p>
                  )}

                  {canRespond && (
                    <div className="flex gap-2 pt-2">
                      <Button
                        size="sm"
                        onClick={() => handleRespond(req.id, "approve")}
                        disabled={pending}
                      >
                        <Check className="mr-1 h-4 w-4" />
                        Setuju &amp; Tukar Jadwal
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRespond(req.id, "reject")}
                        disabled={pending}
                      >
                        <X className="mr-1 h-4 w-4" />
                        Tolak
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
