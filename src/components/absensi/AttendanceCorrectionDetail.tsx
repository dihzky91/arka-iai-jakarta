"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Shuffle,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import {
  cancelAttendanceCorrection,
  decideAttendanceCorrection,
  getAttendanceCorrectionDetail,
  reassignAttendanceCorrection,
} from "@/server/actions/attendance-correction";
import { listAttendanceCorrectionApprovers } from "@/server/actions/attendance-management";
import { APP_TIME_ZONE } from "@/lib/utils";

type StateKey = "diajukan" | "disetujui" | "ditolak" | "dibatalkan";
type ActionKey = "submit" | "approve" | "reject" | "cancel" | "reassign";

interface CorrectionEvent {
  id: string;
  action: ActionKey;
  oldState: StateKey | null;
  newState: StateKey | null;
  beforeValues: Record<string, unknown> | null;
  afterValues: Record<string, unknown> | null;
  reason: string | null;
  actorId: string | null;
  createdAt: string;
}

interface CorrectionRequestView {
  id: string;
  workDate: string;
  state: StateKey;
  requesterName: string;
  approverName: string | null;
  createdAt: string;
  assignedApproverId?: string | null;
  proposedInAt?: string | null;
  proposedOutAt?: string | null;
  baseValues?: { checkInAt?: string | null; checkOutAt?: string | null } | null;
  reason?: string;
  decidedAt?: string | null;
  approverNames?: Record<string, string>;
  events?: CorrectionEvent[];
}

export interface AttendanceCorrectionDetailData {
  scope: "mine" | "assigned" | "manage";
  request: CorrectionRequestView;
}

const STATE_LABEL: Record<StateKey, string> = {
  diajukan: "Diajukan",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

const ACTION_LABEL: Record<ActionKey, string> = {
  submit: "Pengajuan dibuat",
  approve: "Disetujui",
  reject: "Ditolak",
  cancel: "Dibatalkan pemohon",
  reassign: "Dialihkan pengelola",
};

function stateVariant(state: StateKey) {
  if (state === "disetujui") return "default" as const;
  if (state === "ditolak") return "destructive" as const;
  if (state === "dibatalkan") return "secondary" as const;
  return "outline" as const;
}

function formatWib(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function actionIcon(action: ActionKey) {
  if (action === "approve") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
  if (action === "reject") return <XCircle className="h-3.5 w-3.5 text-red-600" />;
  if (action === "cancel") return <Ban className="h-3.5 w-3.5 text-amber-600" />;
  if (action === "reassign") return <Shuffle className="h-3.5 w-3.5 text-blue-600" />;
  return <Clock className="h-3.5 w-3.5 text-muted-foreground" />;
}

function valueAt(values: Record<string, unknown> | null, key: string): string | null {
  const v = values?.[key];
  return typeof v === "string" ? v : null;
}

function approverLabel(
  values: Record<string, unknown> | null,
  approverNames?: Record<string, string>,
): string {
  const id = values?.assignedApproverId;
  if (typeof id !== "string" || !id) return "—";
  return approverNames?.[id] ?? id;
}

function renderEventBody(
  event: CorrectionEvent,
  approverNames?: Record<string, string>,
) {
  if (event.action === "submit") {
    return (
      <p className="mt-1 text-muted-foreground">
        Usulan masuk: {formatWib(valueAt(event.afterValues, "proposedInAt"))} ·
        Usulan pulang: {formatWib(valueAt(event.afterValues, "proposedOutAt"))}
      </p>
    );
  }
  if (event.action === "approve") {
    return (
      <div className="mt-1 space-y-0.5 text-muted-foreground">
        <p>
          Sebelum — masuk: {formatWib(valueAt(event.beforeValues, "checkInAt"))} ·
          pulang: {formatWib(valueAt(event.beforeValues, "checkOutAt"))}
        </p>
        <p>
          Efektif — masuk: {formatWib(valueAt(event.afterValues, "checkInAt"))} ·
          pulang: {formatWib(valueAt(event.afterValues, "checkOutAt"))}
        </p>
      </div>
    );
  }
  if (event.action === "reassign") {
    return (
      <p className="mt-1 text-muted-foreground">
        Approver: {approverLabel(event.beforeValues, approverNames)} →{" "}
        {approverLabel(event.afterValues, approverNames)}
      </p>
    );
  }
  return null;
}

export function AttendanceCorrectionDetail({
  initial,
  canApprove,
  canManage,
}: {
  initial: AttendanceCorrectionDetailData;
  canApprove: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [reassignOpen, setReassignOpen] = useState(false);
  const [approvers, setApprovers] = useState<
    Array<{ id: string; namaLengkap: string }>
  >([]);
  const [approverId, setApproverId] = useState("");
  const [reassignReason, setReassignReason] = useState("");

  const req = data.request;
  const isPending = req.state === "diajukan";
  const isManagerScope = data.scope === "manage";

  const refresh = async () => {
    const res = await getAttendanceCorrectionDetail({ requestId: req.id });
    if (res.ok) setData({ scope: res.scope, request: res.request as CorrectionRequestView });
  };

  const handleDecide = async (decision: "approve" | "reject") => {
    setPending(true);
    try {
      const res = await decideAttendanceCorrection({
        requestId: req.id,
        decision,
        reason: decision === "reject" ? rejectReason : undefined,
      });
      if (!res.ok) {
        if (res.code === "STALE_BASE") {
          toast.error("Data absensi berubah. Muat ulang dan tinjau pengajuan.");
          await refresh();
          return;
        }
        toast.error(res.error);
        return;
      }
      toast.success(
        decision === "approve"
          ? "Koreksi disetujui."
          : "Koreksi ditolak.",
      );
      setConfirmApprove(false);
      setRejectOpen(false);
      await refresh();
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  const handleCancel = async () => {
    setPending(true);
    try {
      const res = await cancelAttendanceCorrection({ requestId: req.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan dibatalkan.");
      await refresh();
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  const openReassign = async () => {
    setReassignOpen(true);
    setApproverId("");
    setReassignReason("");
    try {
      setApprovers(await listAttendanceCorrectionApprovers());
    } catch {
      setApprovers([]);
    }
  };

  const handleReassign = async () => {
    if (!approverId) {
      toast.error("Pilih approver tujuan.");
      return;
    }
    if (reassignReason.trim().length < 3) {
      toast.error("Alasan pengalihan minimal 3 karakter.");
      return;
    }
    setPending(true);
    try {
      const res = await reassignAttendanceCorrection({
        requestId: req.id,
        approverUserId: approverId,
        reason: reassignReason,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan dialihkan.");
      setReassignOpen(false);
      await refresh();
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild size="sm" variant="ghost">
          <Link href="/absensi/koreksi">
            <ArrowLeft className="mr-1 h-4 w-4" />
            Kembali
          </Link>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void refresh()}
          disabled={pending}
        >
          <RefreshCw className="mr-1 h-3.5 w-3.5" />
          Muat ulang
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Badge variant={stateVariant(req.state)}>
              {STATE_LABEL[req.state]}
            </Badge>
            Koreksi Work date {req.workDate}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            Pemohon: <span className="text-foreground">{req.requesterName}</span>
            {req.approverName
              ? ` · Approver: ${req.approverName}`
              : isPending && " · Perlu penetapan approver"}
          </p>
          <p className="text-muted-foreground">
            Diajukan {formatWib(req.createdAt)}
            {req.decidedAt ? ` · Diputuskan ${formatWib(req.decidedAt)}` : ""}
          </p>
          {!isManagerScope && (
            <>
              <div className="grid gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs sm:grid-cols-2">
                <p>
                  Usulan masuk:{" "}
                  <span className="font-medium text-foreground">
                    {formatWib(req.proposedInAt)}
                  </span>
                </p>
                <p>
                  Usulan pulang:{" "}
                  <span className="font-medium text-foreground">
                    {formatWib(req.proposedOutAt)}
                  </span>
                </p>
              </div>
              {req.reason && (
                <p className="rounded-lg bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  Alasan: {req.reason}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {!isManagerScope && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Nilai koreksi</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            <p>
              Sebelum — masuk: {formatWib(req.baseValues?.checkInAt)} · pulang:{" "}
              {formatWib(req.baseValues?.checkOutAt)}
            </p>
            <p>
              Usulan — masuk: {formatWib(req.proposedInAt)} · pulang:{" "}
              {formatWib(req.proposedOutAt)}
            </p>
            {(() => {
              const approved = req.events?.find((e) => e.action === "approve");
              if (!approved) return null;
              return (
                <p>
                  Efektif — masuk:{" "}
                  {formatWib(valueAt(approved.afterValues, "checkInAt"))} ·
                  pulang: {formatWib(valueAt(approved.afterValues, "checkOutAt"))}
                </p>
              );
            })()}
          </CardContent>
        </Card>
      )}

      {!isManagerScope && req.events && req.events.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Riwayat</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {req.events.map((event) => (
              <div key={event.id} className="flex items-start gap-3">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
                  {actionIcon(event.action)}
                </div>
                <div className="min-w-0 flex-1 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {ACTION_LABEL[event.action]}
                    </span>
                    <span className="text-muted-foreground">
                      {formatWib(event.createdAt)}
                    </span>
                  </div>
                  {renderEventBody(event, req.approverNames)}
                  {event.reason && (
                    <p className="mt-1 text-muted-foreground">
                      Catatan: {event.reason}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {isManagerScope && isPending && canManage && (
          <Button type="button" variant="outline" onClick={() => void openReassign()}>
            <Shuffle className="mr-1.5 h-4 w-4" />
            Alihkan
          </Button>
        )}

        {isPending && canApprove && data.scope !== "mine" && !isManagerScope && (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectOpen(true)}
              disabled={pending}
            >
              <XCircle className="mr-1.5 h-4 w-4" />
              Tolak
            </Button>
            <Button
              type="button"
              onClick={() => setConfirmApprove(true)}
              disabled={pending}
            >
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              Setujui
            </Button>
          </>
        )}

        {isPending && data.scope === "mine" && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleCancel()}
            disabled={pending}
          >
            <Ban className="mr-1.5 h-4 w-4" />
            Batalkan Pengajuan
          </Button>
        )}
      </div>

      <Dialog open={confirmApprove} onOpenChange={setConfirmApprove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Setujui koreksi absensi?</DialogTitle>
            <DialogDescription>
              Persetujuan menulis overlay jam efektif dan tercatat di audit.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmApprove(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={() => void handleDecide("approve")}
              disabled={pending}
            >
              {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Setujui
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tolak koreksi absensi</DialogTitle>
            <DialogDescription>
              Alasan penolakan wajib diisi dan dicatat pada riwayat.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Alasan penolakan</Label>
            <Textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              maxLength={500}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectOpen(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDecide("reject")}
              disabled={pending}
            >
              {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Tolak
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reassignOpen} onOpenChange={setReassignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alihkan pengajuan terbuka</DialogTitle>
            <DialogDescription>
              Pilih approver aktif berizin dan catat alasan pengalihan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Approver tujuan</Label>
              <Select value={approverId} onValueChange={setApproverId}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih approver…" />
                </SelectTrigger>
                <SelectContent>
                  {approvers.length === 0 ? (
                    <SelectItem value="__none__" disabled>
                      Tidak ada approver berizin
                    </SelectItem>
                  ) : (
                    approvers.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.namaLengkap}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Alasan pengalihan</Label>
              <Textarea
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                rows={3}
                maxLength={500}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReassignOpen(false)}
              disabled={pending}
            >
              Batal
            </Button>
            <Button type="button" onClick={() => void handleReassign()} disabled={pending}>
              {pending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Alihkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
