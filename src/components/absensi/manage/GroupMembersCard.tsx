"use client";

import { useState, useTransition } from "react";
import { ChevronDown, Users } from "lucide-react";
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
import { Checkbox } from "@/components/ui/checkbox";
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  assignAttendanceGroupMemberships,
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
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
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
  const unassignedUsers = eligibleUsers.filter(
    (user) => !groupOfUser.has(user.id),
  );
  const unassigned = unassignedUsers.length;
  const filteredUsers = searchQuery.trim()
    ? eligibleUsers.filter((user) =>
        user.namaLengkap.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : eligibleUsers;

  const toggleUser = (id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const triggerLabel =
    selectedUserIds.length === 0
      ? "Pilih pegawai"
      : selectedUserIds.length === 1
        ? (eligibleUsers.find((u) => u.id === selectedUserIds[0])
            ?.namaLengkap ?? "1 pegawai dipilih")
        : `${selectedUserIds.length} pegawai dipilih`;

  const handleAssign = () => {
    if (selectedUserIds.length === 0) return;
    startTransition(async () => {
      const result = await assignAttendanceGroupMemberships({
        userIds: selectedUserIds,
        groupId: group.id,
        effectiveFrom,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(
        result.count > 1
          ? `${result.count} pegawai dijadwalkan masuk grup.`
          : "Pegawai dijadwalkan masuk grup.",
      );
      setSelectedUserIds([]);
      setSearchQuery("");
      setPickerOpen(false);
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
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  id="member-user"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  className="min-h-11 w-full justify-between font-normal sm:min-h-9"
                >
                  <span className="truncate">{triggerLabel}</span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] min-w-[260px] p-2"
              >
                <div className="space-y-2">
                  <Input
                    placeholder="Cari nama pegawai..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    {unassigned > 0 && (
                      <button
                        type="button"
                        className="text-primary hover:underline"
                        onClick={() =>
                          setSelectedUserIds(unassignedUsers.map((u) => u.id))
                        }
                      >
                        Pilih belum punya grup ({unassigned})
                      </button>
                    )}
                    {selectedUserIds.length > 0 && (
                      <button
                        type="button"
                        className="ml-auto text-muted-foreground hover:underline"
                        onClick={() => setSelectedUserIds([])}
                      >
                        Bersihkan ({selectedUserIds.length})
                      </button>
                    )}
                  </div>
                  <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
                    {filteredUsers.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        Pegawai tidak ditemukan.
                      </p>
                    ) : (
                      filteredUsers.map((user) => {
                        const checked = selectedUserIds.includes(user.id);
                        return (
                          <label
                            key={user.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleUser(user.id)}
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {user.namaLengkap}
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {groupOfUser.get(user.id) ?? "Belum punya grup"}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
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
            disabled={isPending || selectedUserIds.length === 0 || !effectiveFrom}
            onClick={handleAssign}
          >
            {selectedUserIds.length > 1
              ? `Masukkan ke grup (${selectedUserIds.length})`
              : "Masukkan ke grup"}
          </Button>
        </div>

        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada pegawai di grup ini.
          </p>
        ) : (
          <div className="space-y-3 border-t border-border/60 pt-3">
            {members.length > 5 && (
              <Input
                placeholder="Cari anggota di grup ini..."
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                className="sm:max-w-xs"
              />
            )}
            <ul className="space-y-2">
              {members
                .filter(
                  (m) =>
                    !memberSearch.trim() ||
                    m.userName
                      .toLowerCase()
                      .includes(memberSearch.trim().toLowerCase()),
                )
                .map((member) => {
                  const isScheduled = member.effectiveFrom > today;
                  return (
                    <li
                      key={member.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 p-3 text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium">{member.userName}</p>
                          {member.effectiveTo ? (
                            <Badge variant="secondary">
                              Berakhir {member.effectiveTo}
                            </Badge>
                          ) : isScheduled ? (
                            <Badge variant="outline">Terjadwal</Badge>
                          ) : (
                            <Badge variant="default">Aktif</Badge>
                          )}
                        </div>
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
                            const min =
                              afterStart > tomorrow ? afterStart : tomorrow;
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
                  );
                })}
            </ul>
          </div>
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
