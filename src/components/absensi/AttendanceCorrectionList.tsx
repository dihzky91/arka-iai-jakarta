"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { listAttendanceCorrectionApprovers } from "@/server/actions/attendance-management";
import {
  listAttendanceCorrections,
  reassignAttendanceCorrection,
} from "@/server/actions/attendance-correction";
import { APP_TIME_ZONE } from "@/lib/utils";

type Scope = "mine" | "assigned" | "manage";
type StateKey = "diajukan" | "disetujui" | "ditolak" | "dibatalkan";

interface CorrectionRow {
  id: string;
  workDate: string;
  state: StateKey;
  requesterName: string;
  approverName: string | null;
  createdAt: string;
  assignedApproverId?: string | null;
  proposedInAt?: string | null;
  proposedOutAt?: string | null;
  reason?: string;
  decidedAt?: string | null;
}

const STATE_LABEL: Record<StateKey, string> = {
  diajukan: "Diajukan",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

function stateVariant(state: StateKey) {
  if (state === "disetujui") return "default" as const;
  if (state === "ditolak") return "destructive" as const;
  if (state === "dibatalkan") return "secondary" as const;
  return "outline" as const;
}

function formatWib(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function AttendanceCorrectionList({
  canRequest,
  canApprove,
  canManage,
}: {
  canRequest: boolean;
  canApprove: boolean;
  canManage: boolean;
}) {
  const tabs: Array<{ scope: Scope; label: string }> = [];
  if (canRequest) tabs.push({ scope: "mine", label: "Pengajuan Saya" });
  if (canApprove) tabs.push({ scope: "assigned", label: "Perlu Persetujuan" });
  if (canManage) tabs.push({ scope: "manage", label: "Pengalihan" });

  const [scope, setScope] = useState<Scope>(tabs[0]?.scope ?? "mine");
  const [rows, setRows] = useState<CorrectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const requestSeqRef = useRef(0);
  const PAGE_SIZE = 25;

  const [reassignTarget, setReassignTarget] = useState<CorrectionRow | null>(null);
  const [approvers, setApprovers] = useState<
    Array<{ id: string; namaLengkap: string }>
  >([]);
  const [approverId, setApproverId] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const [reassigning, setReassigning] = useState(false);

  const load = useCallback(
    async (nextScope: Scope, nextPage: number, append: boolean) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await listAttendanceCorrections({
          scope: nextScope,
          page: nextPage,
          pageSize: PAGE_SIZE,
        });
        // Abaikan respons dari tab/halaman yang sudah tidak aktif.
        if (seq !== requestSeqRef.current) return;
        if (!res.ok) {
          setError(res.error);
          if (!append) setRows([]);
          setHasMore(false);
          return;
        }
        const nextRows = res.rows as CorrectionRow[];
        setRows((prev) => (append ? [...prev, ...nextRows] : nextRows));
        setHasMore(nextRows.length === PAGE_SIZE);
        setPage(nextPage);
      } catch {
        if (seq !== requestSeqRef.current) return;
        setError("Gagal memuat daftar koreksi.");
        if (!append) setRows([]);
        setHasMore(false);
      } finally {
        if (seq === requestSeqRef.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    setRows([]);
    setPage(1);
    setHasMore(false);
    void load(scope, 1, false);
  }, [scope, load]);

  const openReassign = async (row: CorrectionRow) => {
    setReassignTarget(row);
    setApproverId("");
    setReassignReason("");
    try {
      const list = await listAttendanceCorrectionApprovers();
      setApprovers(list);
    } catch {
      setApprovers([]);
    }
  };

  const submitReassign = async () => {
    if (!reassignTarget) return;
    if (!approverId) {
      toast.error("Pilih approver tujuan.");
      return;
    }
    if (reassignReason.trim().length < 3) {
      toast.error("Alasan pengalihan minimal 3 karakter.");
      return;
    }
    setReassigning(true);
    try {
      const res = await reassignAttendanceCorrection({
        requestId: reassignTarget.id,
        approverUserId: approverId,
        reason: reassignReason,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengajuan dialihkan.");
      setReassignTarget(null);
      void load(scope, 1, false);
    } finally {
      setReassigning(false);
    }
  };

  if (tabs.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Anda tidak memiliki akses koreksi absensi.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Tabs value={scope} onValueChange={(v) => setScope(v as Scope)}>
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.scope} value={tab.scope}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={scope}>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {scope === "manage"
                  ? "Hanya pengajuan terbuka dengan informasi minimum untuk pengalihan."
                  : "Riwayat pengajuan koreksi absensi."}
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void load(scope, 1, false)}
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1 h-3.5 w-3.5" />
                )}
                Muat ulang
              </Button>
            </div>

            {error && (
              <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {error}
              </p>
            )}

            {!loading && rows.length === 0 && !error && (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  Belum ada pengajuan koreksi.
                </CardContent>
              </Card>
            )}

            {rows.map((row) => (
              <Card key={row.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={stateVariant(row.state)}>
                        {STATE_LABEL[row.state]}
                      </Badge>
                      <span className="text-sm font-medium text-foreground">
                        Work date {row.workDate}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Pemohon: {row.requesterName}
                      {row.approverName
                        ? ` · Approver: ${row.approverName}`
                        : row.state === "diajukan" && " · Perlu penetapan approver"}
                      {" · Diajukan "}
                      {formatWib(row.createdAt)}
                    </p>
                    {row.proposedInAt || row.proposedOutAt ? (
                      <p className="text-xs text-muted-foreground">
                        Usulan masuk: {formatWib(row.proposedInAt)} · pulang:{" "}
                        {formatWib(row.proposedOutAt)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {scope === "manage" && row.state === "diajukan" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void openReassign(row)}
                      >
                        Alihkan
                      </Button>
                    )}
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/absensi/koreksi/${row.id}`}>
                        Detail <ArrowRight className="ml-1 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}

            {rows.length > 0 && (
              <div className="flex flex-col items-center gap-2 pt-2">
                <p className="text-xs text-muted-foreground">
                  Menampilkan {rows.length} pengajuan
                </p>
                {hasMore && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={() => void load(scope, page + 1, true)}
                  >
                    {loading && (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    )}
                    Muat lagi
                  </Button>
                )}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(reassignTarget)}
        onOpenChange={(open) => {
          if (!open) setReassignTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alihkan pengajuan koreksi</DialogTitle>
            <DialogDescription>
              Pilih approver aktif berizin. Alasan wajib dicatat di audit.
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
              onClick={() => setReassignTarget(null)}
              disabled={reassigning}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={() => void submitReassign()}
              disabled={reassigning}
            >
              {reassigning && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Alihkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
