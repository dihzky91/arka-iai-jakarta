"use client";

import { useState, useTransition } from "react";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  assignAttendanceGroupMembership,
  endAttendanceGroupMembership,
  type AttendanceGroupSummary,
} from "@/server/actions/attendance-management";
import { addDaysToIsoDate } from "@/lib/utils";

export function GroupMembersCard({
  group,
  groups,
  eligibleUsers,
  today,
  onChanged,
}: {
  group: AttendanceGroupSummary;
  groups: AttendanceGroupSummary[];
  eligibleUsers: Array<{ id: string; namaLengkap: string }>;
  today: string;
  onChanged: () => void;
}) {
  const tomorrow = addDaysToIsoDate(today, 1);
  const [userId, setUserId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(tomorrow);
  const [ending, setEnding] = useState<{
    id: string;
    userName: string;
    min: string;
  } | null>(null);
  const [endDate, setEndDate] = useState("");
  const [isPending, startTransition] = useTransition();

  const isCurrent = (membership: { effectiveTo: string | null }) =>
    !membership.effectiveTo || membership.effectiveTo > today;
  const members = group.memberships.filter(isCurrent);
  const groupOfUser = new Map(
    groups.flatMap((item) =>
      item.memberships
        .filter(isCurrent)
        .map((membership) => [membership.userId, item.name]),
    ),
  );
  const unassigned = eligibleUsers.filter(
    (user) => !groupOfUser.has(user.id),
  ).length;

  const handleAssign = () => {
    startTransition(async () => {
      const result = await assignAttendanceGroupMembership({
        userId,
        groupId: group.id,
        effectiveFrom,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success("Pegawai dijadwalkan masuk grup.");
      setUserId("");
      onChanged();
    });
  };

  const handleEnd = () => {
    if (!ending || endDate < ending.min) return;
    startTransition(async () => {
      try {
        const result = await endAttendanceGroupMembership({
          membershipId: ending.id,
          effectiveTo: endDate,
        });
        if (!result.ok) return void toast.error(result.error);
        toast.success("Tanggal akhir keanggotaan tersimpan.");
        setEnding(null);
        onChanged();
      } catch {
        toast.error("Gagal menyimpan perubahan keanggotaan.");
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="h-4 w-4" />
          Pegawai di {group.name} ({members.length})
        </CardTitle>
        <CardDescription>
          Memindahkan pegawai dari grup lain menutup keanggotaan lamanya
          otomatis.
          {unassigned > 0 && ` ${unassigned} pegawai aktif belum punya grup.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="member-user">Pegawai</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger id="member-user" className="w-full">
                <SelectValue placeholder="Pilih pegawai" />
              </SelectTrigger>
              <SelectContent>
                {eligibleUsers.map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.namaLengkap} ·{" "}
                    {groupOfUser.get(user.id) ?? "Belum punya grup"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="member-from">Berlaku mulai</Label>
            <Input
              id="member-from"
              type="date"
              min={tomorrow}
              value={effectiveFrom}
              onChange={(event) => setEffectiveFrom(event.target.value)}
            />
          </div>
          <Button
            className="min-h-11 sm:min-h-9"
            disabled={isPending || !userId || !effectiveFrom}
            onClick={handleAssign}
          >
            Masukkan ke grup
          </Button>
        </div>

        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada pegawai di grup ini.
          </p>
        ) : (
          <ul className="space-y-2">
            {members.map((member) => (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 p-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium">{member.userName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {member.effectiveFrom} →{" "}
                    {member.effectiveTo ?? "seterusnya"}
                  </p>
                </div>
                {!member.effectiveTo && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-10 sm:min-h-8"
                    disabled={isPending}
                    onClick={() => {
                      const afterStart = addDaysToIsoDate(
                        member.effectiveFrom,
                        1,
                      );
                      const min = afterStart > tomorrow ? afterStart : tomorrow;
                      setEndDate(min);
                      setEnding({
                        id: member.id,
                        userName: member.userName,
                        min,
                      });
                    }}
                  >
                    Keluarkan
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog
        open={Boolean(ending)}
        onOpenChange={(open) => {
          if (!open && !isPending) setEnding(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keluarkan dari grup</DialogTitle>
            <DialogDescription>
              {ending?.userName} keluar dari grup mulai tanggal yang dipilih.
              Riwayat keanggotaan tetap tersimpan.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              handleEnd();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="membership-end-date">Tanggal akhir efektif</Label>
              <Input
                id="membership-end-date"
                type="date"
                required
                min={ending?.min}
                value={endDate}
                disabled={isPending}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => setEnding(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                Keluarkan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
