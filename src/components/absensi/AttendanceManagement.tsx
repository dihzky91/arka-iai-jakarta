"use client";

import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import {
  Archive,
  CalendarOff,
  Clock,
  MapPin,
  Plus,
  UserCog,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { addDaysToIsoDate } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import {
  archiveAttendanceLocation,
  createAttendanceGroup,
  createAttendanceLocation,
  deleteAttendanceGroupHoliday,
  listAttendanceGroups,
  listAttendanceHolidayOverview,
  listAttendanceLocations,
  listAttendanceShifts,
  upsertAttendanceGroupHoliday,
  type AttendanceGroupSummary,
  type AttendanceLocationPoolItem,
  type AttendanceShiftWithVersions,
} from "@/server/actions/attendance-management";
import { GroupMembersCard } from "./manage/GroupMembersCard";
import { GroupScheduleCard } from "./manage/GroupScheduleCard";
import { LocationSearch } from "./manage/LocationSearch";
import { ScheduleExceptionCard } from "./manage/ScheduleExceptionCard";

const OfficeLocationMapPicker = dynamic(
  () =>
    import("./OfficeLocationMapPicker").then((m) => m.OfficeLocationMapPicker),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[240px] items-center justify-center rounded-lg border bg-muted/30 text-xs text-muted-foreground">
        Memuat peta lokasi...
      </div>
    ),
  },
);

type HolidayOverview = Awaited<
  ReturnType<typeof listAttendanceHolidayOverview>
>;

interface AttendanceManagementProps {
  initialShifts: AttendanceShiftWithVersions[];
  initialLocations: AttendanceLocationPoolItem[];
  initialGroups: AttendanceGroupSummary[];
  initialHolidays: HolidayOverview;
  eligibleUsers: Array<{ id: string; namaLengkap: string }>;
  approverCandidates: Array<{ id: string; namaLengkap: string }>;
  today: string;
}

export function AttendanceManagement({
  initialShifts,
  initialLocations,
  initialGroups,
  initialHolidays,
  eligibleUsers,
  approverCandidates,
  today,
}: AttendanceManagementProps) {
  const [shifts, setShifts] = useState(initialShifts);
  const [locations, setLocations] = useState(initialLocations);
  const [groups, setGroups] = useState(initialGroups);
  const [holidays, setHolidays] = useState(initialHolidays);
  const [isPending, startTransition] = useTransition();

  const [archiveTarget, setArchiveTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);

  // Location form
  const [locDialogOpen, setLocDialogOpen] = useState(false);
  const [locName, setLocName] = useState("");
  const [locLat, setLocLat] = useState(-6.2088);
  const [locLng, setLocLng] = useState(106.8456);
  const [locRadius, setLocRadius] = useState("150");

  // Group forms
  const [groupDialogOpen, setGroupDialogOpen] = useState(false);
  const [groupCode, setGroupCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    initialGroups[0]?.id ?? "",
  );

  // Group holiday form
  const [holGroupId, setHolGroupId] = useState(initialGroups[0]?.id ?? "");
  const [holDate, setHolDate] = useState(addDaysToIsoDate(today, 1));
  const [holKind, setHolKind] = useState<"off" | "working_override">("off");
  const [holLabel, setHolLabel] = useState("");

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const userName = (userId: string) =>
    eligibleUsers.find((user) => user.id === userId)?.namaLengkap ?? userId;

  const refreshAll = () => {
    startTransition(async () => {
      const [nextShifts, nextLocs, nextGroups, nextHolidays] =
        await Promise.all([
          listAttendanceShifts(),
          listAttendanceLocations(),
          listAttendanceGroups(),
          listAttendanceHolidayOverview(),
        ]);
      setShifts(nextShifts);
      setLocations(nextLocs);
      setGroups(nextGroups);
      setHolidays(nextHolidays);
    });
  };

  const handleConfirmArchive = () => {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    startTransition(async () => {
      const res = await archiveAttendanceLocation({ id: target.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Lokasi "${target.label}" berhasil diarsipkan.`);
      refreshAll();
    });
  };

  const handleCreateLocation = () => {
    startTransition(async () => {
      const res = await createAttendanceLocation({
        namaLokasi: locName,
        lat: locLat,
        lng: locLng,
        radiusMeter: Number(locRadius) || 150,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Lokasi absensi baru berhasil ditambahkan.");
      setLocDialogOpen(false);
      setLocName("");
      refreshAll();
    });
  };

  const handleCreateGroup = () => {
    startTransition(async () => {
      const res = await createAttendanceGroup({
        code: groupCode,
        name: groupName,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Grup berhasil dibuat. Atur jadwalnya di bawah.");
      setGroupDialogOpen(false);
      setGroupCode("");
      setGroupName("");
      setSelectedGroupId(res.groupId);
      setGroups(await listAttendanceGroups());
    });
  };

  const handleUpsertGroupHoliday = () => {
    if (!holGroupId) return;
    startTransition(async () => {
      const res = await upsertAttendanceGroupHoliday({
        groupId: holGroupId,
        workDate: holDate,
        kind: holKind,
        label: holLabel,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aturan libur grup tersimpan.");
      setHolLabel("");
      refreshAll();
    });
  };

  const handleDeleteGroupHoliday = (groupId: string, workDate: string) => {
    startTransition(async () => {
      const res = await deleteAttendanceGroupHoliday({ groupId, workDate });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Aturan libur grup dihapus.");
      refreshAll();
    });
  };

  const groupPicker = (
    <div className="flex flex-wrap items-end gap-2">
      {groups.length > 0 && (
        <div className="min-w-0 flex-1 space-y-1.5 sm:max-w-sm">
          <Label htmlFor="select-group">Grup</Label>
          <Select value={selectedGroupId} onValueChange={setSelectedGroupId}>
            <SelectTrigger id="select-group" className="w-full">
              <SelectValue placeholder="Pilih grup..." />
            </SelectTrigger>
            <SelectContent>
              {groups.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <Button
        variant="outline"
        className="min-h-11 sm:min-h-9"
        onClick={() => setGroupDialogOpen(true)}
      >
        <Plus className="mr-1.5 h-4 w-4" />
        Buat Grup
      </Button>
    </div>
  );

  const noGroup = (
    <EmptyState
      icon={Users}
      title="Belum ada grup absensi"
      description="Buat grup dulu, lalu atur jadwal dan masukkan pegawai."
    />
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <Tabs defaultValue="schedule" className="space-y-4">
        <TabsList className="flex !h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="schedule" className="min-h-10 flex-none gap-1.5">
            <Clock className="h-4 w-4" />
            Jadwal
          </TabsTrigger>
          <TabsTrigger value="members" className="min-h-10 flex-none gap-1.5">
            <Users className="h-4 w-4" />
            Pegawai
          </TabsTrigger>
          <TabsTrigger value="overrides" className="min-h-10 flex-none gap-1.5">
            <UserCog className="h-4 w-4" />
            Pengecualian
          </TabsTrigger>
          <TabsTrigger value="locations" className="min-h-10 flex-none gap-1.5">
            <MapPin className="h-4 w-4" />
            Lokasi GPS
          </TabsTrigger>
          <TabsTrigger value="holidays" className="min-h-10 flex-none gap-1.5">
            <CalendarOff className="h-4 w-4" />
            Kalender Libur
          </TabsTrigger>
        </TabsList>

        <TabsContent value="schedule" className="space-y-4">
          {groupPicker}
          {selectedGroup ? (
            <GroupScheduleCard
              key={selectedGroup.id}
              group={selectedGroup}
              shifts={shifts}
              locations={locations}
              approverCandidates={approverCandidates}
              userName={userName}
              today={today}
              onChanged={refreshAll}
            />
          ) : (
            noGroup
          )}
        </TabsContent>

        <TabsContent value="members" className="space-y-4">
          {groupPicker}
          {selectedGroup ? (
            <GroupMembersCard
              key={selectedGroup.id}
              group={selectedGroup}
              groups={groups}
              eligibleUsers={eligibleUsers}
              today={today}
              onChanged={refreshAll}
            />
          ) : (
            noGroup
          )}
        </TabsContent>

        <TabsContent value="overrides">
          <ScheduleExceptionCard
            eligibleUsers={eligibleUsers}
            userName={userName}
            today={today}
          />
        </TabsContent>

        {/* ── TAB 2: LOKASI ───────────────────────────────────────────────── */}
        <TabsContent value="locations" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Pool Lokasi Geofence</CardTitle>
                <CardDescription>
                  Menggunakan master lokasi existing. Pengeditan berlaku pada
                  jadwal yang disimpan berikutnya; lokasi historis diarsipkan
                  agar riwayat tetap terbaca.
                </CardDescription>
              </div>
              <Button
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => setLocDialogOpen(true)}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Tambah Lokasi
              </Button>
            </CardHeader>
            <CardContent>
              {locations.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="Belum ada lokasi absensi"
                  description="Tambahkan lokasi kantor atau site ujian untuk validasi geofence WFO."
                />
              ) : (
                <>
                  <div className="space-y-3 md:hidden">
                    {locations.map((loc) => (
                      <div
                        key={loc.id}
                        className="space-y-2 rounded-xl border border-border/60 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{loc.namaLokasi}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              Radius {loc.radiusMeter} m · {loc.lat.toFixed(5)},{" "}
                              {loc.lng.toFixed(5)}
                            </p>
                          </div>
                          <Badge
                            variant={loc.isActive ? "default" : "secondary"}
                          >
                            {loc.isActive ? "Aktif" : "Diarsipkan"}
                          </Badge>
                        </div>
                        {loc.isActive && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="min-h-10 text-destructive"
                            onClick={() =>
                              setArchiveTarget({
                                id: loc.id,
                                label: loc.namaLokasi,
                              })
                            }
                          >
                            <Archive className="mr-1 h-4 w-4" />
                            Arsipkan
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nama Lokasi</TableHead>
                          <TableHead>Koordinat</TableHead>
                          <TableHead>Radius</TableHead>
                          <TableHead>Referensi Grup</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {locations.map((loc) => (
                          <TableRow key={loc.id}>
                            <TableCell className="font-medium">
                              {loc.namaLokasi}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {loc.radiusMeter} m
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {loc.referencedByGroupCount} versi
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={loc.isActive ? "default" : "secondary"}
                              >
                                {loc.isActive ? "Aktif" : "Diarsipkan"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {loc.isActive && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive"
                                  onClick={() =>
                                    setArchiveTarget({
                                      id: loc.id,
                                      label: loc.namaLokasi,
                                    })
                                  }
                                >
                                  <Archive className="mr-1 h-4 w-4" />
                                  Arsipkan
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="holidays" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Libur Khusus Grup</CardTitle>
                <CardDescription>
                  Liburkan satu grup, atau tetapkan masuk pada hari libur
                  nasional/cuti bersama.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Grup</Label>
                    <Select value={holGroupId} onValueChange={setHolGroupId}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pilih grup..." />
                      </SelectTrigger>
                      <SelectContent>
                        {groups.map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tanggal (paling cepat besok)</Label>
                    <Input
                      type="date"
                      min={addDaysToIsoDate(today, 1)}
                      value={holDate}
                      onChange={(e) => setHolDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Jenis Aturan</Label>
                    <Select
                      value={holKind}
                      onValueChange={(v) =>
                        setHolKind(v as "off" | "working_override")
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="off">Libur grup</SelectItem>
                        <SelectItem value="working_override">
                          Tetap masuk
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Keterangan</Label>
                    <Input
                      value={holLabel}
                      onChange={(e) => setHolLabel(e.target.value)}
                      placeholder="Contoh: Piket Ujian Nasional"
                    />
                  </div>
                </div>
                <Button
                  className="min-h-10 w-full"
                  disabled={isPending}
                  onClick={handleUpsertGroupHoliday}
                >
                  Simpan Aturan Libur Grup
                </Button>

                <div className="space-y-2 pt-2">
                  {holidays.groupHolidays.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Belum ada libur khusus grup.
                    </p>
                  ) : (
                    holidays.groupHolidays.map((h) => (
                      <div
                        key={`${h.groupId}-${h.workDate}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/60 p-2.5 text-xs"
                      >
                        <div>
                          <p className="font-medium tabular-nums">
                            {h.workDate} · {h.label}
                          </p>
                          <p className="text-muted-foreground">
                            {h.kind === "working_override"
                              ? "Tetap masuk"
                              : "Libur grup"}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={isPending}
                          onClick={() =>
                            handleDeleteGroupHoliday(h.groupId, h.workDate)
                          }
                        >
                          Hapus
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Kalender Bersama</CardTitle>
                <CardDescription>
                  Diambil langsung dari Libur Nasional dan Cuti Bersama ARKA.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                    Libur Nasional ({holidays.nationalHolidays.length})
                  </h4>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {holidays.nationalHolidays.slice(0, 20).map((h) => (
                      <div
                        key={h.id}
                        className="flex justify-between rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
                      >
                        <span className="tabular-nums font-medium">
                          {h.date}
                        </span>
                        <span className="truncate pl-2 text-muted-foreground">
                          {h.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                    Cuti Bersama ({holidays.cutiBersama.length})
                  </h4>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {holidays.cutiBersama.slice(0, 20).map((c) => (
                      <div
                        key={c.id}
                        className="flex justify-between rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
                      >
                        <span className="tabular-nums font-medium">
                          {c.tanggal}
                        </span>
                        <span className="truncate pl-2 text-muted-foreground">
                          {c.keterangan}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialog: Tambah Lokasi (reuse OfficeLocationMapPicker) */}
      <Dialog open={locDialogOpen} onOpenChange={setLocDialogOpen}>
        <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Tambah Lokasi Geofence</DialogTitle>
            <DialogDescription>
              Cari alamat atau klik peta, lalu tentukan radius validasi WFO.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="loc-name">Nama Lokasi</Label>
                <Input
                  id="loc-name"
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  placeholder="Kantor IAI Jakarta"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="loc-rad">Radius (20–5000 m)</Label>
                <Input
                  id="loc-rad"
                  type="number"
                  min={20}
                  max={5000}
                  value={locRadius}
                  onChange={(e) => setLocRadius(e.target.value)}
                />
              </div>
            </div>
            <LocationSearch
              onSelect={(lat, lng) => {
                setLocLat(lat);
                setLocLng(lng);
              }}
            />
            <OfficeLocationMapPicker
              lat={locLat}
              lng={locLng}
              radiusMeter={Number(locRadius) || 150}
              onChange={(lat, lng) => {
                setLocLat(lat);
                setLocLng(lng);
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLocDialogOpen(false)}>
              Batal
            </Button>
            <Button disabled={isPending} onClick={handleCreateLocation}>
              Simpan Lokasi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Buat Grup */}
      <Dialog open={groupDialogOpen} onOpenChange={setGroupDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Grup Absensi</DialogTitle>
            <DialogDescription>
              Setelah grup dibuat, atur jadwalnya dan masukkan pegawai.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="grp-code">Kode Grup</Label>
              <Input
                id="grp-code"
                value={groupCode}
                onChange={(e) => setGroupCode(e.target.value)}
                placeholder="GRP_STAFF_HQ"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grp-name">Nama Grup</Label>
              <Input
                id="grp-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Staf Kantor Pusat"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGroupDialogOpen(false)}>
              Batal
            </Button>
            <Button disabled={isPending} onClick={handleCreateGroup}>
              Buat Grup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AlertDialog: Konfirmasi Arsip */}
      <AlertDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arsipkan Referensi?</AlertDialogTitle>
            <AlertDialogDescription>
              {archiveTarget
                ? `"${archiveTarget.label}" tidak akan dapat dipilih untuk jadwal baru, namun seluruh riwayat yang sudah tercatat tetap dapat dibaca.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmArchive}>
              Arsipkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
