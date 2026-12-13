"use client";

import { useState, useTransition } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  commitAttendanceGroupChange,
  discardAttendanceGroupVersionDraft,
  previewAttendanceGroupChange,
  saveAttendanceGroupVersionDraft,
  type AttendanceGroupSummary,
  type AttendanceLocationPoolItem,
  type AttendanceShiftWithVersions,
} from "@/server/actions/attendance-management";
import type { AttendanceMode } from "@/server/db/schema";
import {
  deriveScheduleForm,
  findShiftVersion,
  planWeek,
  WEEKDAY_DAYS,
  WEEKEND_DAYS,
  type ScheduleBlock,
} from "@/lib/attendance-schedule-form";
import { resolveShiftVersionId } from "./resolve-shift-version";
import {
  ScheduleConfirmDialog,
  type SchedulePreview,
} from "./ScheduleConfirmDialog";

const DAY_LABELS = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];
const MODE_LABELS: Array<[AttendanceMode, string]> = [
  ["wfo", "WFO"],
  ["wfh", "WFH"],
  ["dinas_luar", "Dinas Luar"],
];

type GroupVersion = AttendanceGroupSummary["versions"][number];

/** Ringkasan jadwal satu versi, mis. "Senin–Jumat 09:00–18:00". */
function describeVersion(
  version: GroupVersion,
  shifts: AttendanceShiftWithVersions[],
) {
  if (version.scheduleType !== "fixed") return "Roster (cara lama)";
  const parts = version.fixedWeekdays.flatMap((day) => {
    const found = day.shiftVersionId
      ? findShiftVersion(shifts, day.shiftVersionId)
      : null;
    return found
      ? [
          {
            day: day.isoWeekday,
            time: `${found.version.startTime}–${found.version.endTime}`,
          },
        ]
      : [];
  });
  if (parts.length === 0) return "Semua hari libur";
  const groups: Array<{ from: number; to: number; time: string }> = [];
  for (const part of parts) {
    const last = groups[groups.length - 1];
    if (last && last.time === part.time && last.to === part.day - 1)
      last.to = part.day;
    else groups.push({ from: part.day, to: part.day, time: part.time });
  }
  return groups
    .map(
      (group) =>
        `${DAY_LABELS[group.from - 1]}${group.to > group.from ? `–${DAY_LABELS[group.to - 1]}` : ""} ${group.time}`,
    )
    .join(", ");
}

function BlockFields({
  id,
  title,
  isoDays,
  block,
  onChange,
}: {
  id: string;
  title: string;
  isoDays: number[];
  block: ScheduleBlock;
  onChange: (block: ScheduleBlock) => void;
}) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-border/60 p-3">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {isoDays.map((day) => (
          <label key={day} className="flex min-h-10 items-center gap-2 text-sm">
            <Checkbox
              checked={block.days.includes(day)}
              onCheckedChange={(checked) =>
                onChange({
                  ...block,
                  days:
                    checked === true
                      ? [...block.days, day].sort((a, b) => a - b)
                      : block.days.filter((item) => item !== day),
                })
              }
            />
            {DAY_LABELS[day - 1]}
          </label>
        ))}
      </div>
      {block.days.length === 0 ? (
        <p className="text-xs text-muted-foreground">Libur.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-start`}>Jam masuk</Label>
            <Input
              id={`${id}-start`}
              type="time"
              value={block.startTime}
              onChange={(event) =>
                onChange({ ...block, startTime: event.target.value })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-end`}>Jam pulang</Label>
            <Input
              id={`${id}-end`}
              type="time"
              value={block.endTime}
              onChange={(event) =>
                onChange({ ...block, endTime: event.target.value })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-tolerance`}>Toleransi (menit)</Label>
            <Input
              id={`${id}-tolerance`}
              type="number"
              min={0}
              max={120}
              value={block.tolerance}
              onChange={(event) =>
                onChange({ ...block, tolerance: event.target.value })
              }
            />
          </div>
          {block.endTime <= block.startTime && (
            <p className="col-span-full text-xs text-muted-foreground">
              Jam pulang dihitung pada hari berikutnya.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}

type EditorProps = {
  group: AttendanceGroupSummary;
  shifts: AttendanceShiftWithVersions[];
  locations: AttendanceLocationPoolItem[];
  approverCandidates: Array<{ id: string; namaLengkap: string }>;
  userName: (userId: string) => string;
  onChanged: () => void;
};

/** Isian diambil dari `base`; induk memberi `key` agar dimuat ulang bila `base` berganti. */
function ScheduleEditor({
  group,
  base,
  effectiveFrom,
  shifts,
  locations,
  approverCandidates,
  userName,
  onChanged,
}: EditorProps & { base: GroupVersion | null; effectiveFrom: string }) {
  const previousDays =
    base?.scheduleType === "fixed" ? base.fixedWeekdays : null;

  const [initial] = useState(() => deriveScheduleForm(previousDays, shifts));
  const [form, setForm] = useState(initial.form);
  const [modes, setModes] = useState<AttendanceMode[]>(
    base?.allowedModes ?? ["wfo", "wfh", "dinas_luar"],
  );
  const [requireGps, setRequireGps] = useState(base?.requireWfoGps ?? true);
  const [nationalHoliday, setNationalHoliday] = useState(
    base?.respectNationalHoliday ?? true,
  );
  const [collectiveLeave, setCollectiveLeave] = useState(
    base?.respectCollectiveLeave ?? true,
  );
  const [approverId, setApproverId] = useState(
    base?.correctionApproverUserId ?? "",
  );
  const [locationIds, setLocationIds] = useState<number[]>(() => {
    const active = locations
      .filter((location) => location.isActive)
      .map((item) => item.id);
    return base
      ? base.locations
          .map((item) => item.locationId)
          .filter((id) => active.includes(id))
      : active;
  });
  const [pending, setPending] = useState<{
    versionId: string;
    preview: SchedulePreview;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Setiap percobaan punya draf sendiri dan dibuang bila tidak jadi terbit.
  const discardDraft = async (versionId: string) => {
    const result = await discardAttendanceGroupVersionDraft(versionId);
    if (!result.ok) toast.error(result.error);
    onChanged();
  };

  const handleCancel = () => {
    if (!pending) return;
    setPending(null);
    startTransition(() => discardDraft(pending.versionId));
  };

  const handleSave = () => {
    startTransition(async () => {
      const fixedWeekdays: Array<{
        isoWeekday: number;
        shiftVersionId: string | null;
      }> = [];
      for (const day of planWeek(form, initial.form, previousDays, shifts)) {
        if (!("timing" in day)) {
          fixedWeekdays.push(day);
          continue;
        }
        const resolved = await resolveShiftVersionId(day.timing, {
          key: group.id,
          name: `Jadwal ${group.name}`,
        });
        if (!resolved.ok) return void toast.error(resolved.error);
        fixedWeekdays.push({
          isoWeekday: day.isoWeekday,
          shiftVersionId: resolved.versionId,
        });
      }

      const draft = await saveAttendanceGroupVersionDraft({
        groupId: group.id,
        effectiveFrom,
        scheduleType: "fixed",
        allowedModes: modes,
        requireWfoGps: requireGps,
        respectNationalHoliday: nationalHoliday,
        respectCollectiveLeave: collectiveLeave,
        correctionApproverUserId: approverId || null,
        locationIds,
        fixedWeekdays,
        trial: true,
      });
      if (!draft.ok) return void toast.error(draft.error);

      const preview = await previewAttendanceGroupChange({
        kind: "group_version_publish",
        versionId: draft.versionId,
        reason: "Perubahan jadwal tetap",
      });
      if (!preview.ok) {
        toast.error(preview.error);
        return discardDraft(draft.versionId);
      }
      onChanged();
      setPending({ versionId: draft.versionId, preview: preview.data });
    });
  };

  const handleConfirm = (reason: string) => {
    if (!pending) return;
    startTransition(async () => {
      const result = await commitAttendanceGroupChange({
        kind: "group_version_publish",
        versionId: pending.versionId,
        reason,
        previewToken: pending.preview.token,
        confirmed: true,
      });
      if (!result.ok) {
        toast.error(result.error);
        if (result.code === "PREVIEW_STALE") {
          setPending(null);
          await discardDraft(pending.versionId);
        }
        return;
      }
      toast.success("Jadwal grup tersimpan.");
      setPending(null);
      onChanged();
    });
  };

  return (
    <>
      {base?.scheduleType === "roster" && (
        <p className="rounded-lg border border-border/60 p-3 text-xs text-muted-foreground">
          Grup ini masih memakai roster. Jadwal tetap yang disimpan
          menggantikannya mulai tanggal efektif; data roster lama tidak dihapus.
        </p>
      )}
      {initial.mixed && (
        <p className="rounded-lg border border-border/60 p-3 text-xs text-muted-foreground">
          Jam antarhari saat ini berbeda. Bagian yang tidak Anda ubah tetap
          dipertahankan; bagian yang diubah akan memakai satu jam untuk semua
          hari yang dicentang.
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <BlockFields
          id="weekday"
          title="Weekday (Senin–Jumat)"
          isoDays={WEEKDAY_DAYS}
          block={form.weekday}
          onChange={(weekday) => setForm((value) => ({ ...value, weekday }))}
        />
        <BlockFields
          id="weekend"
          title="Weekend (Sabtu–Minggu)"
          isoDays={WEEKEND_DAYS}
          block={form.weekend}
          onChange={(weekend) => setForm((value) => ({ ...value, weekend }))}
        />
      </div>

      <details className="rounded-xl border border-border/60 p-3">
        <summary className="min-h-8 cursor-pointer text-sm font-semibold">
          Pengaturan absensi grup (mode kerja, GPS, libur, approver)
        </summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {MODE_LABELS.map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                aria-pressed={modes.includes(mode)}
                variant={modes.includes(mode) ? "default" : "outline"}
                onClick={() =>
                  setModes((value) =>
                    value.includes(mode)
                      ? value.length > 1
                        ? value.filter((item) => item !== mode)
                        : value
                      : [...value, mode],
                  )
                }
              >
                {label}
              </Button>
            ))}
          </div>
          {(
            [
              ["sw-gps", "Wajib GPS untuk WFO", requireGps, setRequireGps],
              [
                "sw-nat",
                "Ikuti Libur Nasional",
                nationalHoliday,
                setNationalHoliday,
              ],
              [
                "sw-cb",
                "Ikuti Cuti Bersama",
                collectiveLeave,
                setCollectiveLeave,
              ],
            ] as const
          ).map(([id, label, checked, setChecked]) => (
            <div key={id} className="flex items-center justify-between gap-2">
              <Label htmlFor={id}>{label}</Label>
              <Switch id={id} checked={checked} onCheckedChange={setChecked} />
            </div>
          ))}
          <div className="space-y-1.5">
            <Label>Lokasi WFO</Label>
            <div className="flex flex-wrap gap-1.5">
              {locations
                .filter((location) => location.isActive)
                .map((location) => (
                  <Button
                    key={location.id}
                    type="button"
                    size="sm"
                    aria-pressed={locationIds.includes(location.id)}
                    variant={
                      locationIds.includes(location.id) ? "default" : "outline"
                    }
                    onClick={() =>
                      setLocationIds((value) =>
                        value.includes(location.id)
                          ? value.filter((item) => item !== location.id)
                          : [...value, location.id],
                      )
                    }
                  >
                    {location.namaLokasi}
                  </Button>
                ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="draft-approver">Approver Koreksi</Label>
            <Select
              value={approverId || "none"}
              onValueChange={(value) =>
                setApproverId(value === "none" ? "" : value)
              }
            >
              <SelectTrigger id="draft-approver" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Belum ditetapkan</SelectItem>
                {approverCandidates.map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.namaLengkap}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </details>

      <Button
        className="min-h-11 w-full sm:min-h-9 sm:w-auto"
        disabled={isPending || !effectiveFrom}
        onClick={handleSave}
      >
        {isPending ? "Memproses..." : "Simpan jadwal"}
      </Button>

      <ScheduleConfirmDialog
        key={pending?.preview.token ?? "closed"}
        preview={pending?.preview ?? null}
        userName={userName}
        askReason
        isPending={isPending}
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      />
    </>
  );
}

export function GroupScheduleCard({
  today,
  ...props
}: EditorProps & { today: string }) {
  const { group, shifts } = props;
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  // `versions` sudah urut tanggal efektif terbaru lebih dulu.
  const published = group.versions.filter(
    (version) => version.state === "published",
  );
  const current =
    published.find((version) => version.effectiveFrom <= today) ?? null;
  const upcoming = published
    .filter((version) => version.effectiveFrom > today)
    .reverse();
  // Jadwal yang akan digantikan pada tanggal terpilih.
  const base =
    published.find((version) => version.effectiveFrom <= effectiveFrom) ??
    upcoming[0] ??
    null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Jadwal tetap {group.name}</CardTitle>
        <CardDescription>
          Atur jam kerja, pilih tanggal mulai berlaku, lalu periksa dampaknya.
          Jadwal sebelumnya tetap tersimpan sebagai riwayat.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1 rounded-lg bg-muted/40 p-3 text-sm">
          <p>
            <span className="font-medium">Berlaku sekarang: </span>
            {current ? describeVersion(current, shifts) : "Belum ada jadwal."}
          </p>
          {upcoming.map((version) => (
            <p key={version.id}>
              <span className="font-medium">
                Mulai {version.effectiveFrom}:{" "}
              </span>
              {describeVersion(version, shifts)}
            </p>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="schedule-effective">Berlaku mulai</Label>
          <Input
            id="schedule-effective"
            type="date"
            className="sm:max-w-xs"
            min={today}
            value={effectiveFrom}
            onChange={(event) => setEffectiveFrom(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Isian di bawah mengikuti jadwal yang berlaku pada tanggal ini.
          </p>
        </div>

        <ScheduleEditor
          key={base?.id ?? "baru"}
          base={base}
          effectiveFrom={effectiveFrom}
          {...props}
        />

        {published.length > 0 && (
          <details className="text-xs">
            <summary className="min-h-8 cursor-pointer font-semibold">
              Riwayat jadwal
            </summary>
            <ul className="space-y-1.5 pt-1">
              {group.versions
                .filter((version) => version.state !== "draft")
                .map((version) => (
                  <li
                    key={version.id}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="tabular-nums">
                      {version.effectiveFrom}
                    </span>
                    <span className="text-muted-foreground">
                      {describeVersion(version, shifts)}
                    </span>
                    {version.state === "superseded" && (
                      <Badge variant="secondary">Digantikan</Badge>
                    )}
                  </li>
                ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
