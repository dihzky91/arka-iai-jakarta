"use client";

import { useEffect, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import {
  Archive,
  CalendarOff,
  Clock,
  MapPin,
  Pencil,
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
  type listAttendanceHolidayOverview,
  updateAttendanceLocation,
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

  useEffect(() => {
    setShifts(initialShifts);
  }, [initialShifts]);

  useEffect(() => {
    setLocations(initialLocations);
  }, [initialLocations]);

  useEffect(() => {
    setGroups(initialGroups);
  }, [initialGroups]);

  useEffect(() => {
    setHolidays(initialHolidays);
  }, [initialHolidays]);

  const [archiveTarget, setArchiveTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);

  // Location form
  const [locDialogOpen, setLocDialogOpen] = useState(false);
  const [editingLocationId, setEditingLocationId] = useState<number | null>(
    null,
  );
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
  const [locStatusFilter, setLocStatusFilter] = useState<
    "active" | "archived" | "all"
  >("active");
  const [holidayYearFilter, setHolidayYearFilter] = useState<string>(
    today.slice(0, 4),
  );

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const handleSelectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setHolGroupId(groupId);
  };
  const userName = (userId: string) =>
    eligibleUsers.find((user) => user.id === userId)?.namaLengkap ?? userId;

  const activeLocCount = locations.filter((l) => l.isActive).length;
  const archivedLocCount = locations.length - activeLocCount;
  const filteredLocations = locations.filter((loc) => {
    if (locStatusFilter === "active") return loc.isActive;
    if (locStatusFilter === "archived") return !loc.isActive;
    return true;
  });

  const holidayYears = Array.from(
    new Set([
      today.slice(0, 4),
      ...holidays.nationalHolidays.map((h) => String(h.year)),
      ...holidays.cutiBersama.map((c) => String(c.tahun)),
    ]),
  ).sort((a, b) => b.localeCompare(a));

  const filteredNatHolidays = holidays.nationalHolidays.filter(
    (h) => holidayYearFilter === "all" || String(h.year) === holidayYearFilter,
  );
  const filteredCutiBersama = holidays.cutiBersama.filter(
    (c) => holidayYearFilter === "all" || String(c.tahun) === holidayYearFilter,
  );
  const groupOverrideByDate = new Map(
    holidays.groupHolidays
      .filter((h) => h.groupId === holGroupId)
      .map((h) => [h.workDate, h] as const),
  );

  // Mutasi server action sudah memanggil revalidatePath("/absensi/kelola"),
  // sehingga prop initial* diperbarui otomatis oleh Next.js tanpa fetch ulang 4x.
  const noopRefresh = () => {};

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
    });
  };

  const openCreateLocation = () => {
    setEditingLocationId(null);
    setLocName("");
    setLocLat(-6.2088);
    setLocLng(106.8456);
    setLocRadius("150");
    setLocDialogOpen(true);
  };

  const openEditLocation = (loc: AttendanceLocationPoolItem) => {
    setEditingLocationId(loc.id);
    setLocName(loc.namaLokasi);
    setLocLat(loc.lat);
    setLocLng(loc.lng);
    setLocRadius(String(loc.radiusMeter));
    setLocDialogOpen(true);
  };

  const handleSaveLocation = () => {
    const payload = {
      namaLokasi: locName,
      lat: locLat,
      lng: locLng,
      radiusMeter: Number(locRadius) || 150,
    };
    startTransition(async () => {
      const res =
        editingLocationId !== null
          ? await updateAttendanceLocation({ id: editingLocationId, ...payload })
          : await createAttendanceLocation(payload);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        editingLocationId !== null
          ? "Lokasi absensi berhasil diperbarui."
          : "Lokasi absensi baru berhasil ditambahkan.",
      );
      setLocDialogOpen(false);
      setEditingLocationId(null);
      setLocName("");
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
    });
  };

  const selectedActiveVersion =
    selectedGroup?.versions.find(
      (v) => v.state === "published" && v.effectiveFrom <= today,
    ) ?? null;
  const selectedActiveMembers = selectedGroup
    ? selectedGroup.memberships.filter(
        (m) => !m.effectiveTo || m.effectiveTo > today,
      ).length
    : 0;

  const groupPicker = (
    <div className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5 sm:p-4">
      <div className="flex flex-wrap items-end gap-2">
        {groups.length > 0 && (
          <div className="min-w-0 flex-1 space-y-1.5 sm:max-w-sm">
            <Label htmlFor="select-group">Grup Aktif</Label>
            <Select value={selectedGroupId} onValueChange={handleSelectGroup}>
              <SelectTrigger id="select-group" className="min-h-10 w-full sm:min-h-9">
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
          className="min-h-10 sm:min-h-9"
          onClick={() => setGroupDialogOpen(true)}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          Buat Grup
        </Button>
      </div>
      {selectedGroup && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Badge variant="secondary">{selectedActiveMembers} pegawai aktif</Badge>
          {selectedActiveVersion ? (
            <>
              <Badge variant="outline">
                Mode: {selectedActiveVersion.allowedModes.join(", ").toUpperCase()}
              </Badge>
              <Badge variant="outline">
                {selectedActiveVersion.locations.length} lokasi WFO
              </Badge>
            </>
          ) : (
            <Badge variant="outline">Belum ada jadwal terbit</Badge>
          )}
        </div>
      )}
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
        <TabsList className="flex !h-auto w-full flex-nowrap justify-start gap-1 overflow-x-auto p-1 sm:flex-wrap">
          <TabsTrigger value="schedule" className="min-h-10 flex-none shrink-0 gap-1.5 px-3">
            <Clock className="h-4 w-4" />
            Jadwal
          </TabsTrigger>
          <TabsTrigger value="members" className="min-h-10 flex-none shrink-0 gap-1.5 px-3">
            <Users className="h-4 w-4" />
            Pegawai
          </TabsTrigger>
          <TabsTrigger value="overrides" className="min-h-10 flex-none shrink-0 gap-1.5 px-3">
            <UserCog className="h-4 w-4" />
            Pengecualian
          </TabsTrigger>
          <TabsTrigger value="locations" className="min-h-10 flex-none shrink-0 gap-1.5 px-3">
            <MapPin className="h-4 w-4" />
            Lokasi GPS
          </TabsTrigger>
          <TabsTrigger value="holidays" className="min-h-10 flex-none shrink-0 gap-1.5 px-3">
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
              onChanged={noopRefresh}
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
              onChanged={noopRefresh}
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
                onClick={openCreateLocation}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Tambah Lokasi
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {locations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["active", `Aktif (${activeLocCount})`],
                      ["archived", `Diarsipkan (${archivedLocCount})`],
                      ["all", `Semua (${locations.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <Button
                      key={key}
                      type="button"
                      size="sm"
                      className="min-h-9 sm:min-h-8"
                      variant={locStatusFilter === key ? "default" : "outline"}
                      onClick={() => setLocStatusFilter(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              )}
              {locations.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="Belum ada lokasi absensi"
                  description="Tambahkan lokasi kantor atau site ujian untuk validasi geofence WFO."
                />
              ) : filteredLocations.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Tidak ada lokasi pada filter ini.
                </p>
              ) : (
                <>
                  <div className="space-y-3 md:hidden">
                    {filteredLocations.map((loc) => (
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
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              className="min-h-10"
                              onClick={() => openEditLocation(loc)}
                            >
                              <Pencil className="mr-1 h-4 w-4" />
                              Edit
                            </Button>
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
                          </div>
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
                        {filteredLocations.map((loc) => (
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
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => openEditLocation(loc)}
                                  >
                                    <Pencil className="mr-1 h-4 w-4" />
                                    Edit
                                  </Button>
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
                                </div>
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
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Kalender Bersama</CardTitle>
                  <CardDescription>
                    Diambil langsung dari Libur Nasional dan Cuti Bersama ARKA.
                  </CardDescription>
                </div>
                <Select
                  value={holidayYearFilter}
                  onValueChange={setHolidayYearFilter}
                >
                  <SelectTrigger className="min-h-9 w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua</SelectItem>
                    {holidayYears.map((yr) => (
                      <SelectItem key={yr} value={yr}>
                        {yr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                    Libur Nasional ({filteredNatHolidays.length})
                  </h4>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {filteredNatHolidays.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Tidak ada data libur nasional.
                      </p>
                    ) : (
                      filteredNatHolidays.slice(0, 30).map((h) => {
                        const ov = groupOverrideByDate.get(h.date);
                        return (
                          <div
                            key={h.id}
                            className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
                          >
                            <span className="tabular-nums font-medium">
                              {h.date}
                            </span>
                            <div className="flex min-w-0 items-center gap-1.5">
                              {ov && (
                                <Badge variant="outline" className="shrink-0">
                                  {ov.kind === "working_override"
                                    ? "Tetap masuk"
                                    : "Libur grup"}
                                </Badge>
                              )}
                              <span className="truncate text-muted-foreground">
                                {h.name}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                    Cuti Bersama ({filteredCutiBersama.length})
                  </h4>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {filteredCutiBersama.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Tidak ada data cuti bersama.
                      </p>
                    ) : (
                      filteredCutiBersama.slice(0, 30).map((c) => {
                        const ov = groupOverrideByDate.get(c.tanggal);
                        return (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs"
                          >
                            <span className="tabular-nums font-medium">
                              {c.tanggal}
                            </span>
                            <div className="flex min-w-0 items-center gap-1.5">
                              {ov && (
                                <Badge variant="outline" className="shrink-0">
                                  {ov.kind === "working_override"
                                    ? "Tetap masuk"
                                    : "Libur grup"}
                                </Badge>
                              )}
                              <span className="truncate text-muted-foreground">
                                {c.keterangan}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialog: Tambah / Edit Lokasi (reuse OfficeLocationMapPicker) */}
      <Dialog
        open={locDialogOpen}
        onOpenChange={(open) => {
          setLocDialogOpen(open);
          if (!open) setEditingLocationId(null);
        }}
      >
        <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingLocationId !== null
                ? "Edit Lokasi Geofence"
                : "Tambah Lokasi Geofence"}
            </DialogTitle>
            <DialogDescription>
              {editingLocationId !== null
                ? "Perbarui nama, titik koordinat, atau radius lokasi. Berlaku untuk jadwal yang disimpan berikutnya."
                : "Cari alamat atau klik peta, lalu tentukan radius validasi WFO."}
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
            <Button disabled={isPending} onClick={handleSaveLocation}>
              {editingLocationId !== null ? "Simpan Perubahan" : "Simpan Lokasi"}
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
