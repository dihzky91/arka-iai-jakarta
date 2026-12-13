"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  commitAttendanceScheduleOverride,
  previewAttendanceScheduleOverride,
} from "@/server/actions/attendance-management";
import type { ScheduleOverrideIntent } from "@/server/lib/attendance-schedule-override";
import { toShiftTiming } from "@/lib/attendance-schedule-form";
import { addDaysToIsoDate } from "@/lib/utils";
import { resolveShiftVersionId } from "./resolve-shift-version";
import {
  ScheduleConfirmDialog,
  type SchedulePreview,
} from "./ScheduleConfirmDialog";

export function ScheduleExceptionCard({
  eligibleUsers,
  userName,
  today,
}: {
  eligibleUsers: Array<{ id: string; namaLengkap: string }>;
  userName: (userId: string) => string;
  today: string;
}) {
  const [userId, setUserId] = useState("");
  const [workDate, setWorkDate] = useState(today);
  const [replacementDate, setReplacementDate] = useState(
    addDaysToIsoDate(today, 1),
  );
  const [mode, setMode] = useState<ScheduleOverrideIntent["mode"]>("off");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("18:00");
  const [tolerance, setTolerance] = useState("0");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<{
    intent: ScheduleOverrideIntent;
    preview: SchedulePreview;
  } | null>(null);
  const [isPending, startTransition] = useTransition();
  const needsHours = mode === "work" || mode === "replacement";

  const handlePreview = () => {
    startTransition(async () => {
      let shiftVersionId = "";
      if (needsHours) {
        const resolved = await resolveShiftVersionId(
          toShiftTiming(startTime, endTime, tolerance),
          { key: "KHUSUS", name: "Jadwal Khusus" },
        );
        if (!resolved.ok) return void toast.error(resolved.error);
        shiftVersionId = resolved.versionId;
      }
      const intent: ScheduleOverrideIntent = {
        userIds: [userId],
        workDate,
        mode,
        reason: reason.trim(),
        ...(mode === "work" ? { shiftVersionId } : {}),
        ...(mode === "replacement"
          ? {
              replacementWorkDate: replacementDate,
              replacementShiftVersionId: shiftVersionId,
            }
          : {}),
      };
      const result = await previewAttendanceScheduleOverride({ intent });
      if (!result.ok) return void toast.error(result.error);
      setPending({ intent, preview: result.data });
    });
  };

  const handleConfirm = () => {
    if (!pending) return;
    startTransition(async () => {
      const result = await commitAttendanceScheduleOverride({
        intent: pending.intent,
        token: pending.preview.token,
        confirmed: true,
      });
      if (!result.ok) {
        toast.error(result.error);
        if (result.code === "PREVIEW_STALE") setPending(null);
        return;
      }
      toast.success("Pengecualian jadwal tersimpan.");
      setPending(null);
      setReason("");
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pengecualian individu</CardTitle>
        <CardDescription>
          Ubah jadwal satu pegawai pada tanggal tertentu. Jadwal grup tidak
          berubah.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="override-user">Pegawai</Label>
          <Select value={userId} onValueChange={setUserId}>
            <SelectTrigger id="override-user" className="w-full">
              <SelectValue placeholder="Pilih pegawai" />
            </SelectTrigger>
            <SelectContent>
              {eligibleUsers.map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  {user.namaLengkap}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="override-mode">Perubahan</Label>
          <Select
            value={mode}
            onValueChange={(value) =>
              setMode(value as ScheduleOverrideIntent["mode"])
            }
          >
            <SelectTrigger id="override-mode" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="off">Libur pada tanggal ini</SelectItem>
              <SelectItem value="work">Masuk dengan jam khusus</SelectItem>
              <SelectItem value="replacement">Ganti hari kerja</SelectItem>
              <SelectItem value="revert">Kembalikan ke jadwal grup</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="override-date">
            {mode === "replacement" ? "Tanggal yang diliburkan" : "Tanggal"}
          </Label>
          <Input
            id="override-date"
            type="date"
            min={today}
            value={workDate}
            onChange={(event) => setWorkDate(event.target.value)}
          />
        </div>
        {mode === "replacement" && (
          <div className="space-y-1.5">
            <Label htmlFor="override-replacement-date">
              Tanggal kerja pengganti
            </Label>
            <Input
              id="override-replacement-date"
              type="date"
              min={today}
              value={replacementDate}
              onChange={(event) => setReplacementDate(event.target.value)}
            />
          </div>
        )}
        {needsHours && (
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <div className="space-y-1.5">
              <Label htmlFor="override-start">Jam masuk</Label>
              <Input
                id="override-start"
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-end">Jam pulang</Label>
              <Input
                id="override-end"
                type="time"
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-tolerance">Toleransi</Label>
              <Input
                id="override-tolerance"
                type="number"
                min={0}
                max={120}
                value={tolerance}
                onChange={(event) => setTolerance(event.target.value)}
              />
            </div>
          </div>
        )}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="override-reason">Alasan</Label>
          <Input
            id="override-reason"
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Button
            className="min-h-11 w-full sm:min-h-9 sm:w-auto"
            onClick={handlePreview}
            disabled={
              isPending || !userId || !workDate || reason.trim().length < 3
            }
          >
            Pratinjau perubahan
          </Button>
        </div>
      </CardContent>
      <ScheduleConfirmDialog
        preview={pending?.preview ?? null}
        userName={userName}
        askReason={false}
        isPending={isPending}
        onCancel={() => setPending(null)}
        onConfirm={handleConfirm}
      />
    </Card>
  );
}
