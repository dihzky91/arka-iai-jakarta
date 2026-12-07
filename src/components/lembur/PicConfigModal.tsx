"use client";

import { useEffect, useState } from "react";
import { Loader2, UserCog } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  listActiveUsersForPic,
  updatePenugasanPic,
  type PenugasanPicInfo,
} from "@/server/actions/penugasan";

interface PicConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPic: PenugasanPicInfo | null;
  onUpdated: () => Promise<void>;
}

export function PicConfigModal({
  open,
  onOpenChange,
  currentPic,
  onUpdated,
}: PicConfigModalProps) {
  const [users, setUsers] = useState<PenugasanPicInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState(
    currentPic?.userId ?? "",
  );
  const [reassignPending, setReassignPending] = useState(true);

  useEffect(() => {
    if (!open) return;
    setSelectedUserId(currentPic?.userId ?? "");
    setLoading(true);
    listActiveUsersForPic()
      .then((res) => setUsers(res))
      .finally(() => setLoading(false));
  }, [open, currentPic]);

  const handleSave = async () => {
    if (!selectedUserId) {
      toast.error("Pilih user PIC terlebih dahulu.");
      return;
    }
    setSaving(true);
    try {
      const res = await updatePenugasanPic({
        userId: selectedUserId,
        reassignPending,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.reassignedCount > 0
          ? `PIC Penugasan diubah ke ${res.picNama} (${res.reassignedCount} pengajuan menunggu ikut dialihkan).`
          : `PIC Penugasan ditetapkan ke ${res.picNama}.`,
      );
      onOpenChange(false);
      await onUpdated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-primary" />
            Atur / Delegasikan PIC Penugasan
          </DialogTitle>
          <DialogDescription>
            PIC yang ditetapkan akan menerima setiap pengajuan penugasan untuk
            diverifikasi sebelum diteruskan ke HRD.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>PIC Penugasan Aktif</Label>
            {loading ? (
              <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Memuat daftar pegawai...
              </div>
            ) : (
              <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih pegawai sebagai PIC..." />
                </SelectTrigger>
                <SelectContent>
                  {users.map((u) => (
                    <SelectItem key={u.userId} value={u.userId}>
                      {u.namaLengkap}
                      {u.jabatan ? ` — ${u.jabatan}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/25 p-3">
            <Checkbox
              id="reassign-pending"
              checked={reassignPending}
              onCheckedChange={(v) => setReassignPending(v === true)}
            />
            <Label
              htmlFor="reassign-pending"
              className="cursor-pointer text-xs leading-relaxed text-muted-foreground"
            >
              Alihkan juga pengajuan yang masih berstatus{" "}
              <strong className="text-foreground">Menunggu PIC</strong> ke PIC
              baru ini (berguna saat delegasi).
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            disabled={saving || !selectedUserId}
            onClick={handleSave}
          >
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Simpan PIC
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
