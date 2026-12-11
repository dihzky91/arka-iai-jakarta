"use client";

import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  Clock,
  Layers,
  MapPin,
  Plus,
  Send,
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
import { Switch } from "@/components/ui/switch";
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
  archiveAttendanceShift,
  assignAttendanceGroupMembership,
  createAttendanceGroup,
  createAttendanceLocation,
  createAttendanceShift,
  createAttendanceShiftVersion,
  commitAttendanceGroupChange,
  commitAttendanceScheduleOverride,
  deleteAttendanceGroupHoliday,
  endAttendanceGroupMembership,
  listAttendanceGroups,
  listAttendanceHolidayOverview,
  listAttendanceLocations,
  listAttendanceRoster,
  listAttendanceShifts,
  previewAttendanceGroupChange,
  previewAttendanceScheduleOverride,
  publishAttendanceRoster,
  saveAttendanceGroupVersionDraft,
  saveAttendanceRosterDraft,
  upsertAttendanceGroupHoliday,
  type AttendanceGroupSummary,
  type AttendanceLocationPoolItem,
  type AttendanceRosterItem,
  type AttendanceShiftWithVersions,
  type RosterConflictItem,
} from "@/server/actions/attendance-management";
import type { AttendanceMode } from "@/server/db/schema";
import type { ScheduleOverrideIntent } from "@/server/lib/attendance-schedule-override";

type SchedulePreview = {
  token: string;
  affected: ReadonlyArray<{
    userId: string;
    workDate: string;
    before: { checkoutExpectedAt: string | null };
    after: { checkoutExpectedAt: string | null };
    requiresConfirmation: boolean;
  }>;
};

type ScheduleConfirmation = { preview: SchedulePreview } & (
  | { kind: "group"; versionId: string }
  | { kind: "override"; intent: ScheduleOverrideIntent }
);

function formatCheckout(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      }).format(new Date(value))
    : "—";
}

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

const WEEKDAY_LABELS: Array<{ iso: number; label: string }> = [
  { iso: 1, label: "Senin" },
  { iso: 2, label: "Selasa" },
  { iso: 3, label: "Rabu" },
  { iso: 4, label: "Kamis" },
  { iso: 5, label: "Jumat" },
  { iso: 6, label: "Sabtu" },
  { iso: 7, label: "Minggu" },
];

type HolidayOverview = Awaited<ReturnType<typeof listAttendanceHolidayOverview>>;

interface AttendanceManagementProps {
  initialShifts: AttendanceShiftWithVersions[];
  initialLocations: AttendanceLocationPoolItem[];
  initialGroups: AttendanceGroupSummary[];
  initialHolidays: HolidayOverview;
  eligibleUsers: Array<{
    id: string;
    namaLengkap: string;
    email: string;
    role: string;
  }>;
  approverCandidates: Array<{
    id: string;
    namaLengkap: string;
    email: string;
    role: string;
  }>;
  defaultEffectiveFrom: string;
}

export function AttendanceManagement({
  initialShifts,
  initialLocations,
  initialGroups,
  initialHolidays,
  eligibleUsers,
  approverCandidates,
  defaultEffectiveFrom,
}: AttendanceManagementProps) {
  const [shifts, setShifts] = useState(initialShifts);
  const [locations, setLocations] = useState(initialLocations);
  const [groups, setGroups] = useState(initialGroups);
  const [holidays, setHolidays] = useState(initialHolidays);
  const [isPending, startTransition] = useTransition();
  const today = addDaysToIsoDate(defaultEffectiveFrom, -1);
  const [scheduleConfirmation, setScheduleConfirmation] = useState<ScheduleConfirmation | null>(null);
  const [scheduleReason, setScheduleReason] = useState("");
  const [overrideUser, setOverrideUser] = useState(eligibleUsers[0]?.id ?? "");
  const [overrideDate, setOverrideDate] = useState(today);
  const [replacementDate, setReplacementDate] = useState(defaultEffectiveFrom);
  const [overrideMode, setOverrideMode] = useState<ScheduleOverrideIntent["mode"]>("off");
  const [overrideShift, setOverrideShift] = useState("");

  // Archive confirm modal state
  const [archiveTarget, setArchiveTarget] = useState<
    | { kind: "shift"; id: string; label: string }
    | { kind: "location"; id: number; label: string }
    | null
  >(null);

  // Shift forms
  const [shiftDialogOpen, setShiftDialogOpen] = useState(false);
  const [shiftCode, setShiftCode] = useState("");
  const [shiftName, setShiftName] = useState("");
  const [shiftStart, setShiftStart] = useState("09:00");
  const [shiftEnd, setShiftEnd] = useState("18:00");
  const [shiftOffset, setShiftOffset] = useState<"0" | "1">("0");
  const [shiftTolerance, setShiftTolerance] = useState("0");

  const [newVersionShiftId, setNewVersionShiftId] = useState<string | null>(
    null,
  );
  const [verStart, setVerStart] = useState("09:00");
  const [verEnd, setVerEnd] = useState("18:00");
  const [verOffset, setVerOffset] = useState<"0" | "1">("0");
  const [verTolerance, setVerTolerance] = useState("0");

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
  const [draftEffectiveFrom, setDraftEffectiveFrom] =
    useState(today);
  const [draftRequireGps, setDraftRequireGps] = useState(true);
  const [draftRespectNatHoliday, setDraftRespectNatHoliday] = useState(true);
  const [draftRespectCutiBersama, setDraftRespectCutiBersama] = useState(true);
  const [draftAllowedModes, setDraftAllowedModes] = useState<AttendanceMode[]>([
    "wfo",
    "wfh",
    "dinas_luar",
  ]);
  const [draftCorrectionApproverId, setDraftCorrectionApproverId] =
    useState<string>("");
  const [draftLocationIds, setDraftLocationIds] = useState<number[]>(
    initialLocations.filter((l) => l.isActive).map((l) => l.id),
  );
  const [draftFixedDays, setDraftFixedDays] = useState<Record<number, string>>(() => {
    const activeShifts = initialShifts.filter((shift) => !shift.archivedAt);
    const weekday = activeShifts.find((shift) => shift.code === "DEFAULT_WEEKDAY")?.versions[0]?.id
      ?? activeShifts[0]?.versions[0]?.id ?? "off";
    const weekend = activeShifts.find((shift) => shift.code === "DEFAULT_WEEKEND")?.versions[0]?.id ?? "off";
    return Object.fromEntries(WEEKDAY_LABELS.map(({ iso }) => [iso, iso <= 5 ? weekday : weekend]));
  });

  // Membership form
  const [memberUserId, setMemberUserId] = useState(eligibleUsers[0]?.id ?? "");
  const [endingMembership, setEndingMembership] = useState<
    { id: string; userName: string; minimumDate: string } | null
  >(null);
  const [membershipEndDate, setMembershipEndDate] = useState("");
  const [memberEffectiveFrom, setMemberEffectiveFrom] =
    useState(defaultEffectiveFrom);

  // Roster state
  const [rosterGroupId, setRosterGroupId] = useState(initialGroups[0]?.id ?? "");
  const [rosterFrom, setRosterFrom] = useState(defaultEffectiveFrom);
  const [rosterTo, setRosterTo] = useState(defaultEffectiveFrom);
  const [rosterRows, setRosterRows] = useState<AttendanceRosterItem[]>([]);
  const [rosterUserId, setRosterUserId] = useState(eligibleUsers[0]?.id ?? "");
  const [rosterDate, setRosterDate] = useState(defaultEffectiveFrom);
  const [rosterShiftVerId, setRosterShiftVerId] = useState<string>("off");
  const [rosterConflicts, setRosterConflicts] = useState<RosterConflictItem[]>(
    [],
  );

  // Group holiday form
  const [holGroupId, setHolGroupId] = useState(initialGroups[0]?.id ?? "");
  const [holDate, setHolDate] = useState(defaultEffectiveFrom);
  const [holKind, setHolKind] = useState<"off" | "working_override">("off");
  const [holLabel, setHolLabel] = useState("");

  const activeShiftVersions = shifts
    .filter((s) => !s.archivedAt)
    .flatMap((s) =>
      s.versions.map((v) => ({
        id: v.id,
        label: `${s.name} v${v.version} (${v.startTime}–${v.endTime}${v.endDayOffset === 1 ? " +1" : ""})`,
      })),
    );

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;

  const refreshAll = () => {
    startTransition(async () => {
      const [nextShifts, nextLocs, nextGroups, nextHolidays] = await Promise.all(
        [
          listAttendanceShifts(),
          listAttendanceLocations(),
          listAttendanceGroups(),
          listAttendanceHolidayOverview(),
        ],
      );
      setShifts(nextShifts);
      setLocations(nextLocs);
      setGroups(nextGroups);
      setHolidays(nextHolidays);
    });
  };

  const handleCreateShift = () => {
    startTransition(async () => {
      const res = await createAttendanceShift({
        code: shiftCode,
        name: shiftName,
        startTime: shiftStart,
        endTime: shiftEnd,
        endDayOffset: shiftOffset === "1" ? 1 : 0,
        lateToleranceMinutes: Number(shiftTolerance) || 0,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Master shift berhasil dibuat.");
      setShiftDialogOpen(false);
      setShiftCode("");
      setShiftName("");
      refreshAll();
    });
  };

  const handleCreateShiftVersion = () => {
    if (!newVersionShiftId) return;
    startTransition(async () => {
      const res = await createAttendanceShiftVersion({
        shiftId: newVersionShiftId,
        startTime: verStart,
        endTime: verEnd,
        endDayOffset: verOffset === "1" ? 1 : 0,
        lateToleranceMinutes: Number(verTolerance) || 0,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Versi baru shift (v${res.version}) berhasil dibuat.`);
      setNewVersionShiftId(null);
      refreshAll();
    });
  };

  const handleConfirmArchive = () => {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    startTransition(async () => {
      const res =
        target.kind === "shift"
          ? await archiveAttendanceShift({ shiftId: target.id })
          : await archiveAttendanceLocation({ id: target.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        `${target.kind === "shift" ? "Shift" : "Lokasi"} "${target.label}" berhasil diarsipkan.`,
      );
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
      toast.success("Grup absensi berhasil dibuat.");
      setGroupDialogOpen(false);
      setGroupCode("");
      setGroupName("");
      setSelectedGroupId(res.groupId);
      refreshAll();
    });
  };

  const toggleAllowedMode = (mode: AttendanceMode) => {
    setDraftAllowedModes((prev) =>
      prev.includes(mode)
        ? prev.length > 1
          ? prev.filter((m) => m !== mode)
          : prev
        : [...prev, mode],
    );
  };

  const toggleDraftLocation = (id: number) => {
    setDraftLocationIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSaveGroupDraft = () => {
    if (!selectedGroupId) return;
    startTransition(async () => {
      const res = await saveAttendanceGroupVersionDraft({
        groupId: selectedGroupId,
        effectiveFrom: draftEffectiveFrom,
        scheduleType: "fixed",
        allowedModes: draftAllowedModes,
        requireWfoGps: draftRequireGps,
        respectNationalHoliday: draftRespectNatHoliday,
        respectCollectiveLeave: draftRespectCutiBersama,
        correctionApproverUserId: draftCorrectionApproverId || null,
        locationIds: draftLocationIds,
        fixedWeekdays: WEEKDAY_LABELS.map((w) => ({
          isoWeekday: w.iso,
          shiftVersionId: draftFixedDays[w.iso] === "off" ? null : (draftFixedDays[w.iso] ?? null),
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Draf versi grup berhasil disimpan.");
      refreshAll();
    });
  };

  const handlePublishGroupVersion = (versionId: string) => {
    startTransition(async () => {
      const result = await previewAttendanceGroupChange({
        kind: "group_version_publish", versionId, reason: "Penerbitan jadwal tetap",
      });
      if (!result.ok) return void toast.error(result.error);
      setScheduleReason("");
      setScheduleConfirmation({ kind: "group", versionId, preview: result.data });
    });
  };

  const handlePreviewOverride = () => {
    const intent: ScheduleOverrideIntent = {
      userIds: [overrideUser], workDate: overrideDate, mode: overrideMode,
      reason: scheduleReason.trim(),
      ...(overrideMode === "work" ? { shiftVersionId: overrideShift } : {}),
      ...(overrideMode === "replacement"
        ? { replacementWorkDate: replacementDate, replacementShiftVersionId: overrideShift } : {}),
    };
    startTransition(async () => {
      const result = await previewAttendanceScheduleOverride({ intent });
      if (!result.ok) return void toast.error(result.error);
      setScheduleConfirmation({ kind: "override", intent, preview: result.data });
    });
  };

  const handleConfirmSchedule = () => {
    if (!scheduleConfirmation) return;
    const { preview } = scheduleConfirmation;
    startTransition(async () => {
      const result = scheduleConfirmation.kind === "group"
        ? await commitAttendanceGroupChange({
            kind: "group_version_publish", versionId: scheduleConfirmation.versionId,
            reason: scheduleReason.trim(), previewToken: preview.token, confirmed: true,
          })
        : await commitAttendanceScheduleOverride({
            intent: scheduleConfirmation.intent, token: preview.token, confirmed: true,
          });
      if (!result.ok) {
        toast.error(result.error);
        if (result.code === "PREVIEW_STALE") setScheduleConfirmation(null);
        return;
      }
      toast.success("Perubahan jadwal tersimpan.");
      setScheduleConfirmation(null);
      setScheduleReason("");
      refreshAll();
    });
  };

  const handleAssignMembership = () => {
    if (!selectedGroupId || !memberUserId) return;
    startTransition(async () => {
      const res = await assignAttendanceGroupMembership({
        userId: memberUserId,
        groupId: selectedGroupId,
        effectiveFrom: memberEffectiveFrom,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Anggota grup berhasil dijadwalkan.");
      refreshAll();
    });
  };

  const handleEndMembership = () => {
    if (!endingMembership || membershipEndDate < endingMembership.minimumDate) {
      return;
    }
    startTransition(async () => {
      try {
        const res = await endAttendanceGroupMembership({
          membershipId: endingMembership.id,
          effectiveTo: membershipEndDate,
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success("Tanggal akhir keanggotaan berhasil disimpan.");
        setEndingMembership(null);
        refreshAll();
      } catch {
        toast.error("Gagal menyimpan perubahan keanggotaan.");
      }
    });
  };

  const handleLoadRoster = () => {
    if (!rosterGroupId) return;
    startTransition(async () => {
      const rows = await listAttendanceRoster({
        groupId: rosterGroupId,
        fromDate: rosterFrom,
        toDate: rosterTo,
      });
      setRosterRows(rows);
      setRosterConflicts([]);
    });
  };

  const handleSaveRosterDraft = () => {
    if (!rosterGroupId || !rosterUserId) return;
    startTransition(async () => {
      const res = await saveAttendanceRosterDraft({
        groupId: rosterGroupId,
        entries: [
          {
            userId: rosterUserId,
            workDate: rosterDate,
            shiftVersionId: rosterShiftVerId === "off" ? null : rosterShiftVerId,
          },
        ],
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Draf roster tersimpan.");
      handleLoadRoster();
    });
  };

  const handlePublishRoster = (dryRun: boolean) => {
    if (!rosterGroupId) return;
    startTransition(async () => {
      const res = await publishAttendanceRoster({
        groupId: rosterGroupId,
        fromDate: rosterFrom,
        toDate: rosterTo,
        dryRun,
      });
      setRosterConflicts(res.conflicts ?? []);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        dryRun
          ? `Preview valid: ${res.publishedCount} baris siap diterbitkan tanpa konflik.`
          : `${res.publishedCount} baris roster berhasil diterbitkan.`,
      );
      if (!dryRun) handleLoadRoster();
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

  return (
    <div className="space-y-4 sm:space-y-6">
      <Tabs defaultValue="shifts" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="shifts" className="min-h-10 gap-1.5">
            <Clock className="h-4 w-4" />
            Shift
          </TabsTrigger>
          <TabsTrigger value="locations" className="min-h-10 gap-1.5">
            <MapPin className="h-4 w-4" />
            Lokasi
          </TabsTrigger>
          <TabsTrigger value="groups" className="min-h-10 gap-1.5">
            <Layers className="h-4 w-4" />
            Grup
          </TabsTrigger>
          <TabsTrigger value="overrides" className="min-h-10">
            Jadwal Individu
          </TabsTrigger>
          <TabsTrigger value="roster" className="min-h-10 gap-1.5">
            <CalendarDays className="h-4 w-4" />
            Roster
          </TabsTrigger>
          <TabsTrigger value="holidays" className="min-h-10 gap-1.5">
            <CalendarOff className="h-4 w-4" />
            Kalender Libur
          </TabsTrigger>
        </TabsList>

        {/* ── TAB 1: SHIFT ────────────────────────────────────────────────── */}
        <TabsContent value="shifts" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Pool Shift</CardTitle>
                <CardDescription>
                  Perubahan jam shift dilakukan dengan membuat versi baru agar
                  histori tetap immutable.
                </CardDescription>
              </div>
              <Button
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => setShiftDialogOpen(true)}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Tambah Shift
              </Button>
            </CardHeader>
            <CardContent>
              {shifts.length === 0 ? (
                <EmptyState
                  icon={Clock}
                  title="Belum ada master shift"
                  description="Tambahkan shift kerja (mis. Reguler Siang atau Shift Malam) untuk dipakai pada grup atau roster."
                />
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="space-y-3 md:hidden">
                    {shifts.map((shift) => {
                      const latest = shift.versions[0];
                      return (
                        <div
                          key={shift.id}
                          className="space-y-2 rounded-xl border border-border/60 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium">{shift.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {shift.code} · {shift.versions.length} versi
                              </p>
                            </div>
                            <Badge
                              variant={shift.archivedAt ? "secondary" : "default"}
                            >
                              {shift.archivedAt ? "Diarsipkan" : "Aktif"}
                            </Badge>
                          </div>
                          {latest && (
                            <p className="text-sm tabular-nums">
                              v{latest.version}: {latest.startTime}–
                              {latest.endTime} WIB
                              {latest.endDayOffset === 1 ? " (+1 hari)" : ""} ·
                              Toleransi {latest.lateToleranceMinutes} mnt
                            </p>
                          )}
                          {!shift.archivedAt && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-10"
                                onClick={() => {
                                  setNewVersionShiftId(shift.id);
                                  setVerStart(latest?.startTime ?? "09:00");
                                  setVerEnd(latest?.endTime ?? "18:00");
                                  setVerOffset(
                                    latest?.endDayOffset === 1 ? "1" : "0",
                                  );
                                  setVerTolerance(
                                    String(latest?.lateToleranceMinutes ?? 0),
                                  );
                                }}
                              >
                                Versi Baru
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="min-h-10 text-destructive"
                                onClick={() =>
                                  setArchiveTarget({
                                    kind: "shift",
                                    id: shift.id,
                                    label: shift.name,
                                  })
                                }
                              >
                                <Archive className="mr-1 h-4 w-4" />
                                Arsipkan
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto rounded-xl border border-border/60 md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Kode</TableHead>
                          <TableHead>Nama Shift</TableHead>
                          <TableHead>Versi Terbaru (WIB)</TableHead>
                          <TableHead>Toleransi</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {shifts.map((shift) => {
                          const latest = shift.versions[0];
                          return (
                            <TableRow key={shift.id}>
                              <TableCell className="font-mono text-xs">
                                {shift.code}
                              </TableCell>
                              <TableCell className="font-medium">
                                {shift.name}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {latest
                                  ? `v${latest.version} · ${latest.startTime}–${latest.endTime}${latest.endDayOffset === 1 ? " (+1 hari)" : ""}`
                                  : "—"}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {latest ? `${latest.lateToleranceMinutes} mnt` : "—"}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    shift.archivedAt ? "secondary" : "default"
                                  }
                                >
                                  {shift.archivedAt ? "Diarsipkan" : "Aktif"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                {!shift.archivedAt && (
                                  <div className="flex justify-end gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setNewVersionShiftId(shift.id);
                                        setVerStart(latest?.startTime ?? "09:00");
                                        setVerEnd(latest?.endTime ?? "18:00");
                                        setVerOffset(
                                          latest?.endDayOffset === 1 ? "1" : "0",
                                        );
                                        setVerTolerance(
                                          String(
                                            latest?.lateToleranceMinutes ?? 0,
                                          ),
                                        );
                                      }}
                                    >
                                      Versi Baru
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-destructive"
                                      onClick={() =>
                                        setArchiveTarget({
                                          kind: "shift",
                                          id: shift.id,
                                          label: shift.name,
                                        })
                                      }
                                    >
                                      <Archive className="h-4 w-4" />
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── TAB 2: LOKASI ───────────────────────────────────────────────── */}
        <TabsContent value="locations" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Pool Lokasi Geofence</CardTitle>
                <CardDescription>
                  Menggunakan master lokasi existing. Pengeditan berlaku pada
                  versi grup baru; lokasi historis diarsipkan agar snapshot
                  tetap terbaca.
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
                              Radius {loc.radiusMeter} m ·{" "}
                              {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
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
                                kind: "location",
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
                                      kind: "location",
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

        {/* ── TAB 3: GRUP, VERSI, FIXED SCHEDULE & ANGGOTA ────────────────── */}
        <TabsContent value="groups" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Grup Absensi & Versi Kebijakan</CardTitle>
                <CardDescription>
                  Perubahan versi grup berlaku mulai tanggal efektif mendatang
                  (minimal besok WIB). Versi terbit bersifat immutable.
                </CardDescription>
              </div>
              <Button
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => setGroupDialogOpen(true)}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Buat Grup
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {groups.length === 0 ? (
                <EmptyState
                  icon={Layers}
                  title="Belum ada grup absensi"
                  description="Buat grup absensi untuk mengatur jadwal fixed atau roster, kebijakan GPS WFO, dan daftar anggota."
                />
              ) : (
                <>
                  <div className="max-w-sm space-y-1.5">
                    <Label htmlFor="select-group">Pilih Grup</Label>
                    <Select
                      value={selectedGroupId}
                      onValueChange={setSelectedGroupId}
                    >
                      <SelectTrigger id="select-group">
                        <SelectValue placeholder="Pilih grup..." />
                      </SelectTrigger>
                      <SelectContent>
                        {groups.map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name} ({g.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {selectedGroup && (
                    <div className="grid gap-4 lg:grid-cols-2">
                      {/* Form Draf Versi Baru */}
                      <div className="space-y-3 rounded-xl border border-border/60 p-4">
                        <h3 className="text-sm font-semibold">
                          Buat Draf Versi Baru — {selectedGroup.name}
                        </h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="draft-eff">Tanggal Efektif</Label>
                            <Input
                              id="draft-eff"
                              type="date"
                              value={draftEffectiveFrom}
                              onChange={(e) =>
                                setDraftEffectiveFrom(e.target.value)
                              }
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label>Mode Kerja Diizinkan</Label>
                          <div className="flex flex-wrap gap-2">
                            {(["wfo", "wfh", "dinas_luar"] as AttendanceMode[]).map(
                              (mode) => (
                                <Button
                                  key={mode}
                                  type="button"
                                  size="sm"
                                  variant={
                                    draftAllowedModes.includes(mode)
                                      ? "default"
                                      : "outline"
                                  }
                                  onClick={() => toggleAllowedMode(mode)}
                                >
                                  {mode.toUpperCase().replace("_", " ")}
                                </Button>
                              ),
                            )}
                          </div>
                        </div>

                        <div className="space-y-2 rounded-lg border border-border/60 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="sw-gps">Wajib GPS untuk WFO</Label>
                            <Switch
                              id="sw-gps"
                              checked={draftRequireGps}
                              onCheckedChange={setDraftRequireGps}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="sw-nat">Ikuti Libur Nasional</Label>
                            <Switch
                              id="sw-nat"
                              checked={draftRespectNatHoliday}
                              onCheckedChange={setDraftRespectNatHoliday}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="sw-cb">Ikuti Cuti Bersama</Label>
                            <Switch
                              id="sw-cb"
                              checked={draftRespectCutiBersama}
                              onCheckedChange={setDraftRespectCutiBersama}
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="draft-approver">Approver Koreksi</Label>
                          <Select
                            value={draftCorrectionApproverId || "none"}
                            onValueChange={(v) =>
                              setDraftCorrectionApproverId(
                                v === "none" ? "" : v,
                              )
                            }
                          >
                            <SelectTrigger id="draft-approver">
                              <SelectValue placeholder="Tanpa approver" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">
                                Tanpa approver (kompatibilitas)
                              </SelectItem>
                              {approverCandidates.map((u) => (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.namaLengkap}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-[11px] text-muted-foreground">
                            Hanya akun aktif dengan izin
                            absensi:correction_approve.
                          </p>
                        </div>

                        <div className="space-y-2">
                          <Label>Lokasi WFO Aktif</Label>
                          <div className="flex flex-wrap gap-1.5">
                            {locations
                              .filter((l) => l.isActive)
                              .map((loc) => (
                                <Button
                                  key={loc.id}
                                  type="button"
                                  size="sm"
                                  variant={
                                    draftLocationIds.includes(loc.id)
                                      ? "default"
                                      : "outline"
                                  }
                                  onClick={() => toggleDraftLocation(loc.id)}
                                >
                                  {loc.namaLokasi} ({loc.radiusMeter}m)
                                </Button>
                              ))}
                          </div>
                        </div>

                        {(
                          <div className="space-y-2">
                            <Label>Jadwal Fixed Mingguan (Senin–Minggu)</Label>
                            <div className="space-y-2">
                              {WEEKDAY_LABELS.map((day) => (
                                <div
                                  key={day.iso}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <span className="w-20 text-xs font-medium">
                                    {day.label}
                                  </span>
                                  <Select
                                    value={draftFixedDays[day.iso] ?? "off"}
                                    onValueChange={(v) =>
                                      setDraftFixedDays((prev) => ({
                                        ...prev,
                                        [day.iso]: v,
                                      }))
                                    }
                                  >
                                    <SelectTrigger className="flex-1">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="off">
                                        Tidak bekerja (Off)
                                      </SelectItem>
                                      {activeShiftVersions.map((sv) => (
                                        <SelectItem key={sv.id} value={sv.id}>
                                          {sv.label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <Button
                          className="min-h-11 w-full sm:min-h-9"
                          disabled={isPending}
                          onClick={handleSaveGroupDraft}
                        >
                          Simpan Draf Versi
                        </Button>
                      </div>

                      {/* Riwayat Versi & Anggota */}
                      <div className="space-y-4">
                        <div className="space-y-2 rounded-xl border border-border/60 p-4">
                          <h3 className="text-sm font-semibold">
                            Versi Grup ({selectedGroup.versions.length})
                          </h3>
                          {selectedGroup.versions.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                              Belum ada versi grup. Simpan draf lalu terbitkan.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {selectedGroup.versions.map((ver) => (
                                <div
                                  key={ver.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 p-2.5 text-xs"
                                >
                                  <div>
                                    <p className="font-medium">
                                      Efektif {ver.effectiveFrom} ·{" "}
                                      {ver.scheduleType === "fixed"
                                        ? "Fixed"
                                        : "Roster"}
                                    </p>
                                    <p className="text-muted-foreground">
                                      Mode:{" "}
                                      {ver.allowedModes
                                        .join(", ")
                                        .toUpperCase()}{" "}
                                      · GPS WFO:{" "}
                                      {ver.requireWfoGps ? "Wajib" : "Opsional"}{" "}
                                      · {ver.locations.length} lokasi
                                    </p>
                                    <p className="text-muted-foreground">
                                      Approver koreksi:{" "}
                                      {ver.correctionApproverUserId
                                        ? (approverCandidates.find(
                                            (c) =>
                                              c.id ===
                                              ver.correctionApproverUserId,
                                          )?.namaLengkap ??
                                          "Tidak lagi berizin")
                                        : "Belum ditetapkan"}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        ver.state === "published"
                                          ? "default"
                                          : "secondary"
                                      }
                                    >
                                      {ver.state === "published"
                                        ? "Terbit"
                                        : ver.state === "superseded" ? "Digantikan" : "Draf"}
                                    </Badge>
                                    {ver.state === "draft" && ver.scheduleType === "fixed" && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={isPending}
                                        onClick={() =>
                                          handlePublishGroupVersion(ver.id)
                                        }
                                      >
                                        <Send className="mr-1 h-3.5 w-3.5" />
                                        Terbitkan
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-3 rounded-xl border border-border/60 p-4">
                          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                            <Users className="h-4 w-4" />
                            Anggota Grup ({selectedGroup.memberships.length})
                          </h3>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Select
                              value={memberUserId}
                              onValueChange={setMemberUserId}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Pilih pegawai..." />
                              </SelectTrigger>
                              <SelectContent>
                                {eligibleUsers.map((u) => (
                                  <SelectItem key={u.id} value={u.id}>
                                    {u.namaLengkap}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Input
                              type="date"
                              value={memberEffectiveFrom}
                              onChange={(e) =>
                                setMemberEffectiveFrom(e.target.value)
                              }
                            />
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-10 w-full sm:min-h-9"
                            disabled={isPending}
                            onClick={handleAssignMembership}
                          >
                            Tetapkan Anggota Efektif
                          </Button>
                          <div className="max-h-48 space-y-1.5 overflow-y-auto">
                            {selectedGroup.memberships.map((m) => (
                              <div
                                key={m.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-medium">
                                  {m.userName}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {m.effectiveFrom} →{" "}
                                  {m.effectiveTo ?? "Seterusnya"}
                                </span>
                                {!m.effectiveTo && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={isPending}
                                    onClick={() => {
                                      const nextDate = addDaysToIsoDate(
                                        m.effectiveFrom,
                                        1,
                                      );
                                      const minimumDate =
                                        nextDate > defaultEffectiveFrom
                                          ? nextDate
                                          : defaultEffectiveFrom;
                                      setMembershipEndDate(minimumDate);
                                      setEndingMembership({
                                        id: m.id,
                                        userName: m.userName,
                                        minimumDate,
                                      });
                                    }}
                                  >
                                    Akhiri Keanggotaan
                                  </Button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── TAB 4: ROSTER ───────────────────────────────────────────────── */}
        <TabsContent value="roster" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Editor Roster Fleksibel</CardTitle>
              <CardDescription>
                Simpan draf per pegawai dan tanggal, cek konflik lintas hari,
                lalu terbitkan. Tanggal tanpa baris terbit berstatus Roster
                belum diterbitkan.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label>Grup</Label>
                  <Select
                    value={rosterGroupId}
                    onValueChange={setRosterGroupId}
                  >
                    <SelectTrigger>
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
                  <Label>Dari Tanggal</Label>
                  <Input
                    type="date"
                    value={rosterFrom}
                    onChange={(e) => setRosterFrom(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Sampai Tanggal</Label>
                  <Input
                    type="date"
                    value={rosterTo}
                    onChange={(e) => setRosterTo(e.target.value)}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <Button
                    variant="outline"
                    className="min-h-10 flex-1"
                    disabled={isPending}
                    onClick={handleLoadRoster}
                  >
                    Muat
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-border/60 p-3 sm:grid-cols-4">
                <Select value={rosterUserId} onValueChange={setRosterUserId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pegawai..." />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleUsers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.namaLengkap}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="date"
                  value={rosterDate}
                  onChange={(e) => setRosterDate(e.target.value)}
                />
                <Select
                  value={rosterShiftVerId}
                  onValueChange={setRosterShiftVerId}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">
                      Hari libur / Tidak bekerja (Off)
                    </SelectItem>
                    {activeShiftVersions.map((sv) => (
                      <SelectItem key={sv.id} value={sv.id}>
                        {sv.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  className="min-h-10"
                  disabled={isPending}
                  onClick={handleSaveRosterDraft}
                >
                  Simpan Draf
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-10"
                  disabled={isPending}
                  onClick={() => handlePublishRoster(true)}
                >
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                  Cek Konflik Sebelum Terbit
                </Button>
                <Button
                  size="sm"
                  className="min-h-10"
                  disabled={isPending}
                  onClick={() => handlePublishRoster(false)}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  Terbitkan Roster
                </Button>
              </div>

              {rosterConflicts.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-destructive">
                    <AlertTriangle className="h-4 w-4" />
                    Konflik Terdeteksi ({rosterConflicts.length})
                  </p>
                  {rosterConflicts.map((c, idx) => (
                    <p key={`${c.userId}-${c.workDate}-${idx}`}>
                      • {c.workDate} ({c.userId}): {c.reason}
                    </p>
                  ))}
                </div>
              )}

              {rosterRows.length === 0 ? (
                <EmptyState
                  icon={CalendarDays}
                  title="Belum ada data roster pada rentang ini"
                  description="Muat rentang tanggal atau tambahkan draf jadwal untuk pegawai grup roster."
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border/60">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tanggal Kerja</TableHead>
                        <TableHead>Pegawai</TableHead>
                        <TableHead>Shift</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rosterRows.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="tabular-nums">
                            {row.workDate}
                          </TableCell>
                          <TableCell>{row.userName}</TableCell>
                          <TableCell>
                            {row.shiftVersionId
                              ? (activeShiftVersions.find(
                                  (sv) => sv.id === row.shiftVersionId,
                                )?.label ?? row.shiftVersionId)
                              : "Tidak bekerja (Off)"}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                row.state === "published"
                                  ? "default"
                                  : "secondary"
                              }
                            >
                                    {row.state === "published" ? "Terbit" : "Draf"}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── TAB 5: KALENDER LIBUR ───────────────────────────────────────── */}
        <TabsContent value="overrides">
          <Card>
            <CardHeader><CardTitle>Override jadwal individu</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="override-user">Pegawai</Label>
                <Select value={overrideUser} onValueChange={setOverrideUser}>
                  <SelectTrigger id="override-user"><SelectValue placeholder="Pilih pegawai" /></SelectTrigger>
                  <SelectContent>
                    {eligibleUsers.map((user) => (
                      <SelectItem key={user.id} value={user.id}>{user.namaLengkap}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="override-date">Tanggal kerja WIB</Label>
                <Input id="override-date" type="date" min={today} value={overrideDate} onChange={(e) => setOverrideDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="override-mode">Perubahan</Label>
                <Select value={overrideMode} onValueChange={(value) => setOverrideMode(value as ScheduleOverrideIntent["mode"])}>
                  <SelectTrigger id="override-mode"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">Jadikan hari libur</SelectItem>
                    <SelectItem value="work">Pilih shift kerja</SelectItem>
                    <SelectItem value="replacement">Ganti hari kerja</SelectItem>
                    <SelectItem value="revert">Hapus override</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {overrideMode === "replacement" && (
                <div className="space-y-1.5">
                  <Label htmlFor="override-replacement-date">Tanggal kerja pengganti WIB</Label>
                  <Input id="override-replacement-date" type="date" min={today} value={replacementDate} onChange={(e) => setReplacementDate(e.target.value)} />
                </div>
              )}
              {(overrideMode === "work" || overrideMode === "replacement") && (
                <div className="space-y-1.5">
                  <Label htmlFor="override-shift">Shift</Label>
                  <Select value={overrideShift} onValueChange={setOverrideShift}>
                    <SelectTrigger id="override-shift"><SelectValue placeholder="Pilih shift" /></SelectTrigger>
                    <SelectContent>
                      {activeShiftVersions.map((shift) => (
                        <SelectItem key={shift.id} value={shift.id}>{shift.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="override-reason">Alasan</Label>
                <Input id="override-reason" value={scheduleReason} maxLength={500} onChange={(e) => setScheduleReason(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Button onClick={handlePreviewOverride} disabled={isPending || !overrideUser || !overrideDate || scheduleReason.trim().length < 3}>
                  Pratinjau perubahan
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="holidays" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Override Libur Grup</CardTitle>
                <CardDescription>
                  Tambahkan libur khusus grup (`off`) atau buka hari libur
                  nasional/cuti bersama menjadi hari kerja (`working_override`).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Grup</Label>
                    <Select value={holGroupId} onValueChange={setHolGroupId}>
                      <SelectTrigger>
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
                    <Label>Tanggal</Label>
                    <Input
                      type="date"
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
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="off">Libur Grup (Off)</SelectItem>
                        <SelectItem value="working_override">
                          Override Kerja (Masuk)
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
                      Belum ada override libur per grup.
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
                              ? "Override Kerja"
                              : "Libur Grup"}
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
                <CardTitle>Kalender Bersama (Existing)</CardTitle>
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
      <Dialog open={Boolean(scheduleConfirmation)} onOpenChange={(open) => {
        if (!open && !isPending) setScheduleConfirmation(null);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pratinjau perubahan jadwal</DialogTitle>
            <DialogDescription>Periksa perubahan jam pulang dalam WIB sebelum menyimpan.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">
            {scheduleConfirmation?.preview.affected
              .filter((row) => row.requiresConfirmation || row.before.checkoutExpectedAt !== row.after.checkoutExpectedAt)
              .map((row) => (
                <li key={`${row.userId}:${row.workDate}`}>
                  {eligibleUsers.find((user) => user.id === row.userId)?.namaLengkap ?? row.userId}
                  {" · "}{row.workDate} · {formatCheckout(row.before.checkoutExpectedAt)} → {formatCheckout(row.after.checkoutExpectedAt)}
                  {row.requiresConfirmation && <span className="block font-medium">Sesi terbuka memerlukan konfirmasi.</span>}
                </li>
              ))}
          </ul>
          {scheduleConfirmation?.kind === "group" && (
            <div className="space-y-1.5">
              <Label htmlFor="schedule-confirmation-reason">Alasan perubahan</Label>
              <Input id="schedule-confirmation-reason" maxLength={500} value={scheduleReason} onChange={(e) => setScheduleReason(e.target.value)} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduleConfirmation(null)} disabled={isPending}>Batal</Button>
            <Button onClick={handleConfirmSchedule} disabled={isPending || scheduleReason.trim().length < 3}>Konfirmasi dan simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Tambah Shift */}
      <Dialog open={shiftDialogOpen} onOpenChange={setShiftDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Master Shift</DialogTitle>
            <DialogDescription>
              Durasi shift harus positif dan kurang dari 24 jam (WIB).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sh-code">Kode Shift</Label>
                <Input
                  id="sh-code"
                  value={shiftCode}
                  onChange={(e) => setShiftCode(e.target.value)}
                  placeholder="SHIFT_REG_DAY"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sh-name">Nama Shift</Label>
                <Input
                  id="sh-name"
                  value={shiftName}
                  onChange={(e) => setShiftName(e.target.value)}
                  placeholder="Shift Reguler Siang"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sh-start">Jam Mulai (WIB)</Label>
                <Input
                  id="sh-start"
                  type="time"
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sh-end">Jam Selesai (WIB)</Label>
                <Input
                  id="sh-end"
                  type="time"
                  value={shiftEnd}
                  onChange={(e) => setShiftEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sh-offset">Hari Selesai</Label>
                <Select
                  value={shiftOffset}
                  onValueChange={(v) => setShiftOffset(v as "0" | "1")}
                >
                  <SelectTrigger id="sh-offset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Hari yang sama (+0)</SelectItem>
                    <SelectItem value="1">Hari berikutnya (+1)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sh-tol">Toleransi (0–120 mnt)</Label>
                <Input
                  id="sh-tol"
                  type="number"
                  min={0}
                  max={120}
                  value={shiftTolerance}
                  onChange={(e) => setShiftTolerance(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShiftDialogOpen(false)}>
              Batal
            </Button>
            <Button disabled={isPending} onClick={handleCreateShift}>
              Simpan Shift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Versi Baru Shift */}
      <Dialog
        open={Boolean(newVersionShiftId)}
        onOpenChange={(open) => !open && setNewVersionShiftId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Versi Baru Shift</DialogTitle>
            <DialogDescription>
              Versi sebelumnya tetap terjaga untuk snapshot dan riwayat.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Jam Mulai (WIB)</Label>
                <Input
                  type="time"
                  value={verStart}
                  onChange={(e) => setVerStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Jam Selesai (WIB)</Label>
                <Input
                  type="time"
                  value={verEnd}
                  onChange={(e) => setVerEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Hari Selesai</Label>
                <Select
                  value={verOffset}
                  onValueChange={(v) => setVerOffset(v as "0" | "1")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Hari yang sama (+0)</SelectItem>
                    <SelectItem value="1">Hari berikutnya (+1)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Toleransi (0–120 mnt)</Label>
                <Input
                  type="number"
                  min={0}
                  max={120}
                  value={verTolerance}
                  onChange={(e) => setVerTolerance(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setNewVersionShiftId(null)}
            >
              Batal
            </Button>
            <Button disabled={isPending} onClick={handleCreateShiftVersion}>
              Simpan Versi Baru
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Tambah Lokasi (reuse OfficeLocationMapPicker) */}
      <Dialog open={locDialogOpen} onOpenChange={setLocDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Tambah Lokasi Geofence</DialogTitle>
            <DialogDescription>
              Pilih titik lokasi pada peta dan tentukan radius validasi WFO.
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
              Setelah grup dibuat, tambahkan versi jadwal dan terbitkan dengan
              tanggal efektif mendatang.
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

      <Dialog
        open={Boolean(endingMembership)}
        onOpenChange={(open) => {
          if (!open && !isPending) setEndingMembership(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Akhiri Keanggotaan</DialogTitle>
            <DialogDescription>
              {endingMembership?.userName} keluar dari grup mulai tanggal yang
              dipilih. Riwayat keanggotaan tetap tersimpan.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              handleEndMembership();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="membership-end-date">Tanggal akhir efektif</Label>
              <Input
                id="membership-end-date"
                type="date"
                min={endingMembership?.minimumDate}
                value={membershipEndDate}
                onChange={(event) => setMembershipEndDate(event.target.value)}
                disabled={isPending}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => setEndingMembership(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                Akhiri Keanggotaan
              </Button>
            </DialogFooter>
          </form>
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
                ? `"${archiveTarget.label}" tidak akan dapat dipilih untuk jadwal baru, namun seluruh histori dan snapshot yang sudah tercatat tetap dapat dibaca.`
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
