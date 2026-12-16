"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  AlertCircle,
  AtSign,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  History,
  Loader2,
  MapPin,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  Reply,
  Send,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HtmlEditor } from "@/components/ui/html-editor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { announcementHtmlToText } from "@/lib/html/announcementHtml";
import { splitMentions } from "@/lib/mention-parser";
import { formatTanggal } from "@/lib/utils";
import {
  acknowledgeWeekendBriefing,
  createWeekendComment,
  createWeekendLogbookEntry,
  deleteWeekendComment,
  deleteWeekendLogbookEntry,
  resolveWeekendLogbookFollowup,
  saveWeekendBriefingSummary,
  setWeekendBriefingPic,
  uploadWeekendAttachment,
  type LogbookKategori,
  type LogbookStatus,
  type WeekendBriefingWorkspace,
  type WeekendCommentRow,
  type WeekendLogbookRow,
} from "@/server/actions/jadwal-ujian/catatanWeekend";
import { type LogbookPeriod } from "@/lib/jadwal-ujian/logbook-period";
import { buildWeekendReportHtml } from "./catatan-weekend-print";

const KATEGORI_META: Record<
  LogbookKategori,
  { label: string; badgeClass: string }
> = {
  lancar: {
    label: "Lancar / Normal",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300",
  },
  teknis: {
    label: "Kendala Teknis",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/30 dark:text-rose-300",
  },
  pengajar: {
    label: "Pengajar",
    badgeClass:
      "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/30 dark:text-violet-300",
  },
  peserta: {
    label: "Peserta",
    badgeClass:
      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/30 dark:text-sky-300",
  },
  fasilitas: {
    label: "Fasilitas / Venue",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300",
  },
  kelas_pengganti: {
    label: "Kelas Pengganti",
    badgeClass:
      "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/30 dark:text-indigo-300",
  },
  lainnya: {
    label: "Lainnya",
    badgeClass: "border-border bg-muted/50 text-muted-foreground",
  },
};

function shiftIsoDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function getCurrentTimeHHMM(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

function renderMentionContent(content: string) {
  const parts = splitMentions(content);
  return parts.map((part, idx) =>
    part.mention ? (
      <span
        key={idx}
        className="rounded bg-primary/10 px-1 font-medium text-primary"
      >
        {part.text}
      </span>
    ) : (
      <span key={idx}>{part.text}</span>
    ),
  );
}

function isHtmlContent(value: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(value);
}

function RichContent({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  if (isHtmlContent(content)) {
    const highlightedHtml = content.replace(
      /(^|[\s>])(@[a-zA-Z0-9_.\s]+?)(?=[\s<]|$)/g,
      '$1<span class="rounded bg-primary/10 px-1 font-medium text-primary">$2</span>',
    );
    return (
      <div
        className={`prose prose-sm max-w-none text-foreground dark:prose-invert prose-p:my-1 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 ${className}`}
        dangerouslySetInnerHTML={{ __html: highlightedHtml }}
      />
    );
  }
  return (
    <p className={`whitespace-pre-wrap text-sm leading-relaxed text-foreground ${className}`}>
      {renderMentionContent(content)}
    </p>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

function formatAuditActionLabel(aksi: string): string {
  const map: Record<string, string> = {
    WEEKEND_BRIEFING_CREATED: "Membuat periode logbook",
    WEEKEND_BRIEFING_UPDATED: "Memperbarui catatan utama",
    WEEKEND_COMMENT_CREATED: "Menambahkan catatan diskusi",
    WEEKEND_COMMENT_REPLY: "Membalas diskusi",
    WEEKEND_COMMENT_DELETED: "Menghapus catatan diskusi",
    WEEKEND_BRIEFING_ACKNOWLEDGED: "Konfirmasi dibaca / siap bertugas",
    WEEKEND_BRIEFING_PIC_UPDATED: "Mengatur PIC Staf Admin Weekend",
    WEEKEND_LOGBOOK_CREATED: "Mencatat entri logbook",
    WEEKEND_LOGBOOK_RESOLVED: "Menyelesaikan follow-up",
    WEEKEND_LOGBOOK_DELETED: "Menghapus entri logbook",
  };
  return map[aksi] ?? aksi;
}

export function CatatanWeekendView({
  initialData,
}: {
  initialData: WeekendBriefingWorkspace;
}) {
  const router = useRouter();
  const data = initialData;
  const isWeekend = data.periodType === "weekend";
  const periodLabel = isWeekend ? "Weekend" : "Weekdays";
  const [isPending, startTransition] = useTransition();

  // Summary note edit state
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryTitle, setSummaryTitle] = useState(
    initialData.briefing?.title ?? initialData.defaultTitle,
  );
  const [summaryNote, setSummaryNote] = useState(
    initialData.briefing?.summaryNote ?? "",
  );

  // Comment composer state
  const [commentText, setCommentText] = useState("");
  const [replyTo, setReplyTo] = useState<WeekendCommentRow | null>(null);
  const [commentAttachment, setCommentAttachment] = useState<{
    url: string;
    fileName: string;
  } | null>(null);
  const [uploadingCommentFile, setUploadingCommentFile] = useState(false);
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
  const [mentionSearch, setMentionSearch] = useState("");
  const commentFileRef = useRef<HTMLInputElement>(null);

  // Ack dialog state
  const [ackDialogOpen, setAckDialogOpen] = useState(false);
  const [ackNote, setAckNote] = useState("");

  // Logbook composer state
  const [logDate, setLogDate] = useState(initialData.defaultEventDate);
  const [logTime, setLogTime] = useState(getCurrentTimeHHMM());
  const [logLokasi, setLogLokasi] = useState("");
  const [logKelas, setLogKelas] = useState("__none__");
  const [logKategori, setLogKategori] = useState<LogbookKategori>("lancar");
  const [logStatus, setLogStatus] = useState<LogbookStatus>("selesai");
  const [logDeskripsi, setLogDeskripsi] = useState("");
  const [logAttachment, setLogAttachment] = useState<{
    url: string;
    fileName: string;
  } | null>(null);
  const [uploadingLogFile, setUploadingLogFile] = useState(false);
  const logFileRef = useRef<HTMLInputElement>(null);

  // Logbook filters & dialogs
  const [logFilterStatus, setLogFilterStatus] = useState<"all" | LogbookStatus>("all");
  const [logFilterKategori, setLogFilterKategori] = useState<"all" | LogbookKategori>("all");
  const [resolvingEntry, setResolvingEntry] = useState<Pick<WeekendLogbookRow, "id" | "deskripsi"> | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  function navigateWeekend(targetDate?: string, type: LogbookPeriod = data.periodType, carry = 1, archive = 1) {
    const params = new URLSearchParams({ period: type });
    if (targetDate) params.set("date", targetDate);
    if (carry > 1) params.set("carry", String(carry));
    if (archive > 1) params.set("archive", String(archive));
    startTransition(() => router.push(`/jadwal-ujian/catatan-weekend?${params}`));
  }

  const displayTitle = data.briefing?.title ?? data.defaultTitle;
  const openFollowups = data.logbookEntries.filter(
    (l) => l.status === "perlu_followup",
  );
  const isCurrentUserPic = Boolean(
    isWeekend && data.canWrite && data.picUser && data.picUser.id === data.currentUserId,
  );
  const picAck = data.picUser
    ? data.acks.find((a) => a.userId === data.picUser!.id)
    : undefined;
  const currentUserAck = data.acks.find((a) => a.userId === data.currentUserId);

  function handleChangePic(nextPicUserId: string) {
    startTransition(async () => {
      const res = await setWeekendBriefingPic({
        weekendStartDate: data.weekendStartDate,
        periodType: data.periodType,
        picUserId: nextPicUserId === "__none__" ? null : nextPicUserId,
      });
      if (res.ok) {
        toast.success("PIC Staf Admin Weekend diperbarui.");
      } else {
        toast.error(res.error);
      }
    });
  }

  const uniqueClassNames = useMemo(() => {
    const set = new Set<string>();
    for (const s of data.autoSessions) set.add(s.namaKelas);
    return Array.from(set).sort();
  }, [data.autoSessions]);

  const staffMentionOptions = useMemo(
    () => data.staffOptions.map((s) => ({ id: s.id, label: s.namaLengkap })),
    [data.staffOptions],
  );

  const mentionCandidates = useMemo(() => {
    const q = mentionSearch.trim().toLowerCase();
    return data.staffOptions
      .filter((u) => !q || u.namaLengkap.toLowerCase().includes(q))
      .slice(0, 10);
  }, [mentionSearch, data.staffOptions]);

  function insertMention(name: string) {
    setCommentText((prev) => {
      const mentionSpan = `@${name} `;
      if (!prev || prev === "<p></p>") return `<p>${mentionSpan}</p>`;
      if (prev.endsWith("</p>")) {
        return `${prev.slice(0, -4)} ${mentionSpan}</p>`;
      }
      return `${prev}<p>${mentionSpan}</p>`;
    });
    setMentionPickerOpen(false);
    setMentionSearch("");
  }

  async function handleFileUpload(
    file: File | undefined,
    target: "comment" | "logbook",
  ) {
    if (!file) return;
    if (target === "comment") setUploadingCommentFile(true);
    else setUploadingLogFile(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await uploadWeekendAttachment({
        fileName: file.name,
        contentType: file.type || "application/octet-stream",
        dataUrl,
      });
      if (res.ok) {
        if (target === "comment") setCommentAttachment(res.data);
        else setLogAttachment(res.data);
        toast.success(`Lampiran "${res.data.fileName}" siap dikirim.`);
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error("Gagal memproses file.");
    } finally {
      if (target === "comment") setUploadingCommentFile(false);
      else setUploadingLogFile(false);
    }
  }

  function handleSaveSummary(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveWeekendBriefingSummary({
        weekendStartDate: data.weekendStartDate,
        periodType: data.periodType,
        title: summaryTitle,
        summaryNote,
      });
      if (res.ok) {
        toast.success("Catatan utama briefing disimpan.");
        setEditingSummary(false);
      } else {
        toast.error(res.error);
      }
    });
  }

  function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!announcementHtmlToText(commentText)) return;
    startTransition(async () => {
      const res = await createWeekendComment({
        weekendStartDate: data.weekendStartDate,
        periodType: data.periodType,
        content: commentText.trim(),
        parentId: replyTo?.id ?? null,
        attachmentUrl: commentAttachment?.url ?? null,
        attachmentName: commentAttachment?.fileName ?? null,
      });
      if (res.ok) {
        setCommentText("");
        setReplyTo(null);
        setCommentAttachment(null);
        toast.success("Catatan koordinasi ditambahkan.");
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleAckSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await acknowledgeWeekendBriefing({
        weekendStartDate: data.weekendStartDate,
        periodType: data.periodType,
        note: ackNote,
      });
      if (res.ok) {
        setAckDialogOpen(false);
        setAckNote("");
        toast.success("Konfirmasi siap bertugas tercatat.");
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleAddLogbook(e: React.FormEvent) {
    e.preventDefault();
    if (!announcementHtmlToText(logDeskripsi)) {
      toast.error("Deskripsi kejadian logbook wajib diisi.");
      return;
    }
    startTransition(async () => {
      const res = await createWeekendLogbookEntry({
        weekendStartDate: data.weekendStartDate,
        periodType: data.periodType,
        eventDate: logDate,
        eventTime: logTime || null,
        lokasi: logLokasi.trim() || null,
        kelasNama: logKelas === "__none__" ? null : logKelas,
        kategori: logKategori,
        deskripsi: logDeskripsi.trim(),
        status: logStatus,
        attachmentUrl: logAttachment?.url ?? null,
        attachmentName: logAttachment?.fileName ?? null,
      });
      if (res.ok) {
        setLogDeskripsi("");
        setLogAttachment(null);
        setLogTime(getCurrentTimeHHMM());
        toast.success("Entri logbook berhasil dicatat.");
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleResolveFollowup(e: React.FormEvent) {
    e.preventDefault();
    if (!resolvingEntry) return;
    startTransition(async () => {
      const res = await resolveWeekendLogbookFollowup({
        entryId: resolvingEntry.id,
        resolutionNote,
      });
      if (res.ok) {
        setResolvingEntry(null);
        setResolutionNote("");
        toast.success("Follow-up ditandai selesai.");
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleDeleteCommentConfirm() {
    if (!deletingCommentId) return;
    const target = deletingCommentId;
    setDeletingCommentId(null);
    startTransition(async () => {
      const res = await deleteWeekendComment(target);
      if (res.ok) {
        toast.success("Catatan dihapus.");
      } else {
        toast.error(res.error);
      }
    });
  }

  function handleDeleteLogConfirm() {
    if (!deletingLogId) return;
    const target = deletingLogId;
    setDeletingLogId(null);
    startTransition(async () => {
      const res = await deleteWeekendLogbookEntry(target);
      if (res.ok) {
        toast.success("Entri logbook dihapus.");
      } else {
        toast.error(res.error);
      }
    });
  }

  async function handleCopyWhatsappSummary() {
    const lines: string[] = [
      `*${displayTitle}*`,
      `Periode: ${formatTanggal(data.weekendStartDate)} – ${formatTanggal(data.weekendEndDate)}`,
      "",
    ];
    if (data.locationSummary.length > 0) {
      lines.push("*Ringkasan Kelas:*");
      for (const loc of data.locationSummary) {
        lines.push(`- ${loc.lokasi}: ${loc.totalKelas} kelas`);
      }
      lines.push("");
    }
    if (data.briefing?.summaryNote) {
      lines.push("*Catatan Utama:*");
      lines.push(announcementHtmlToText(data.briefing.summaryNote));
      lines.push("");
    }
    if (openFollowups.length > 0) {
      lines.push(`*Perlu Follow-up (${openFollowups.length}):*`);
      for (const f of openFollowups) {
        lines.push(`- ${f.kelasNama ? `[${f.kelasNama}] ` : ""}${announcementHtmlToText(f.deskripsi)}`);
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n").trim());
      setCopiedSummary(true);
      toast.success("Ringkasan disalin ke clipboard (siap tempel ke WA).");
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      toast.error("Gagal menyalin ringkasan.");
    }
  }

  const rootComments = data.comments.filter((c) => !c.parentId);
  const repliesByParent = useMemo(() => {
    const map = new Map<string, WeekendCommentRow[]>();
    for (const c of data.comments) {
      if (!c.parentId) continue;
      if (!map.has(c.parentId)) map.set(c.parentId, []);
      map.get(c.parentId)!.push(c);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
    return map;
  }, [data.comments]);

  const filteredLogbook = data.logbookEntries.filter((entry) => {
    if (logFilterStatus !== "all" && entry.status !== logFilterStatus) return false;
    if (logFilterKategori !== "all" && entry.kategori !== logFilterKategori) return false;
    return true;
  });

  function handlePrintReport() {
    const printWin = window.open("", "_blank", "width=960,height=720");
    if (!printWin) {
      toast.error("Pop-up diblokir browser. Izinkan pop-up untuk mencetak laporan.");
      return;
    }
    const html = buildWeekendReportHtml(data, displayTitle);
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/60 bg-card p-2 print:hidden">
        {(["weekdays", "weekend"] as const).map((type) => (
          <Button key={type} type="button" variant={data.periodType === type ? "default" : "ghost"}
            aria-pressed={data.periodType === type} aria-label={type === "weekdays" ? "Weekdays (Sen–Jum)" : "Weekend (Sab–Min)"} disabled={isPending} className="min-w-0 px-2"
            onClick={() => navigateWeekend(data.weekendStartDate, type)}>
            {type === "weekdays" ? "Weekdays" : "Weekend"} <span className="hidden sm:inline">{type === "weekdays" ? "(Sen–Jum)" : "(Sab–Min)"}</span>
          </Button>
        ))}
      </div>
      {/* Top Period Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-3.5 shadow-sm sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="h-9 w-9 shrink-0 sm:h-8 sm:w-8"
            onClick={() => navigateWeekend(shiftIsoDate(data.weekendStartDate, -7))}
            disabled={isPending}
            title="Minggu sebelumnya"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1 px-1 text-center sm:flex-initial sm:text-left">
            <p className="truncate text-sm font-semibold text-foreground">{displayTitle}</p>
            <p className="truncate text-xs text-muted-foreground">
              {formatTanggal(data.weekendStartDate)} –{" "}
              {formatTanggal(data.weekendEndDate)}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="h-9 w-9 shrink-0 sm:h-8 sm:w-8"
            onClick={() => navigateWeekend(shiftIsoDate(data.weekendStartDate, 7))}
            disabled={isPending}
            title="Minggu berikutnya"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() => navigateWeekend()}
            disabled={isPending}
          >
            Minggu Ini
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center print:hidden">
          {isCurrentUserPic ? (
            <Button
              type="button"
              variant={currentUserAck ? "secondary" : "default"}
              size="sm"
              className="col-span-2 h-9 sm:col-span-1 sm:h-8"
              onClick={() => {
                setAckNote(currentUserAck?.note ?? "");
                setAckDialogOpen(true);
              }}
              disabled={isPending}
            >
              <UserCheck className="h-4 w-4" />
              {currentUserAck ? "Sudah Konfirmasi" : "Konfirmasi Siap Bertugas"}
            </Button>
          ) : data.picUser ? (
            <div
              className={`col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium sm:col-span-1 sm:h-8 ${
                picAck
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-300"
                  : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {picAck
                  ? `Siap bertugas · ${data.picUser.namaLengkap}`
                  : `Menunggu konfirmasi ${data.picUser.namaLengkap}`}
              </span>
            </div>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 sm:h-8"
            onClick={handleCopyWhatsappSummary}
          >
            {copiedSummary ? (
              <Check className="h-4 w-4 text-emerald-600" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            Salin WA
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 sm:h-8"
            onClick={handlePrintReport}
          >
            <Printer className="h-4 w-4" />
            Cetak Laporan
          </Button>
        </div>
      </div>

      {/* Auto-Summary KPI Strip (compact 2x2 on mobile) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground sm:text-xs">
            <span className="truncate">Kelas {periodLabel}</span>
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary sm:h-4 sm:w-4" />
          </div>
          <p className="mt-1 text-xl font-bold tabular-nums text-foreground sm:mt-1.5 sm:text-2xl">
            {data.autoSessions.length}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground sm:mt-1 sm:text-xs">
            {data.locationSummary.length > 0
              ? data.locationSummary
                .map((l) => `${l.lokasi}: ${l.totalKelas}`)
                .join(" · ")
              : "Belum ada sesi"}
          </p>
        </div>

        <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground sm:text-xs">
            <span className="truncate">Koordinasi</span>
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-sky-600 sm:h-4 sm:w-4" />
          </div>
          <p className="mt-1 text-xl font-bold tabular-nums text-foreground sm:mt-1.5 sm:text-2xl">
            {data.comments.length}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground sm:mt-1 sm:text-xs">
            {data.comments.length > 0
              ? `Terakhir: ${data.comments[0]?.authorName}`
              : "Belum ada catatan"}
          </p>
        </div>

        {isWeekend ? (
        <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground sm:text-xs">
            <span className="truncate">PIC Weekend</span>
            <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 sm:h-4 sm:w-4" />
          </div>
          <p className="mt-1 truncate text-sm font-bold text-foreground sm:mt-1.5 sm:text-base">
            {data.picUser ? data.picUser.namaLengkap : "Belum dipilih"}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground sm:mt-1 sm:text-xs">
            {!data.picUser
              ? "Pilih PIC di panel samping"
              : picAck
                ? "Sudah konfirmasi siap"
                : "Menunggu konfirmasi"}
          </p>
        </div>

        ) : null}
        <div className="rounded-xl border border-border/60 bg-card p-3 shadow-sm sm:p-4">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-muted-foreground sm:text-xs">
            <span className="truncate">Logbook</span>
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-amber-600 sm:h-4 sm:w-4" />
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5 sm:mt-1.5 sm:gap-2">
            <p className="text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {data.logbookEntries.length}
            </p>
            {openFollowups.length > 0 ? (
              <Badge
                variant="outline"
                className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-800 sm:text-[11px] dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                {openFollowups.length} follow-up
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground sm:mt-1 sm:text-xs">
            {openFollowups.length > 0
              ? "Perlu tindak lanjut"
              : "Tercatat & terkendali"}
          </p>
        </div>
      </div>

      {(data.carriedFollowups.length > 0 || data.carryPage > 1) && (
        <section className="space-y-3 rounded-xl border border-amber-300/60 bg-card p-4">
          <h2 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-amber-600" /> Tindak lanjut periode sebelumnya</h2>
          {data.carriedFollowups.map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{announcementHtmlToText(entry.deskripsi).slice(0, 240)}</p>
                <p className="text-xs text-muted-foreground">{formatTanggal(entry.eventDate)} · {entry.kelasNama || entry.createdByName || "Tim Kursus"}</p>
                <Link href={`/jadwal-ujian/catatan-weekend?period=${data.periodType}&date=${entry.sourceDate}`} className="text-xs text-primary underline">Buka periode asal</Link>
              </div>
              {data.canWrite && <Button size="sm" variant="outline" disabled={isPending} onClick={() => { setResolvingEntry(entry); setResolutionNote(""); }}><Check className="h-4 w-4" /> Selesaikan</Button>}
            </div>
          ))}
          <div className="flex justify-between gap-2">
            <Button size="sm" variant="outline" disabled={isPending || data.carryPage <= 1} onClick={() => navigateWeekend(data.weekendStartDate, data.periodType, data.carryPage - 1, data.archivePage)}>Sebelumnya</Button>
            <Button size="sm" variant="outline" disabled={isPending || !data.hasMoreCarry} onClick={() => navigateWeekend(data.weekendStartDate, data.periodType, data.carryPage + 1, data.archivePage)}>Berikutnya</Button>
          </div>
        </section>
      )}

      {/* Main Content + Right Sidebar */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <Tabs defaultValue="briefing" className="min-w-0 space-y-4">
          <div className="sticky top-14 z-10 -mx-1 bg-background/95 px-1 pt-1 backdrop-blur supports-[backdrop-filter]:bg-background/85 print:hidden">
            <TabsList
              variant="line"
              className="grid !h-auto w-full grid-cols-4 gap-1 rounded-xl border border-border/60 bg-muted/40 p-1 sm:flex sm:justify-start sm:rounded-none sm:border-0 sm:border-b sm:border-border/60 sm:bg-transparent sm:p-0"
            >
              <TabsTrigger
                value="briefing"
                className="relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm sm:min-h-0 sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-none sm:rounded-t-lg sm:px-3 sm:py-2 sm:text-sm sm:data-[state=active]:bg-primary/5 sm:data-[state=active]:shadow-none"
              >
                <div className="relative flex items-center justify-center">
                  <MessageSquare className="h-4 w-4" />
                  {data.comments.length > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold tabular-nums text-primary-foreground sm:hidden">
                      {data.comments.length}
                    </span>
                  ) : null}
                </div>
                <span className="truncate sm:hidden">Briefing</span>
                <span className="hidden sm:inline">Briefing &amp; Diskusi</span>
                {data.comments.length > 0 ? (
                  <Badge variant="secondary" className="hidden h-5 min-w-5 rounded-full px-1.5 text-[11px] sm:inline-flex">
                    {data.comments.length}
                  </Badge>
                ) : null}
              </TabsTrigger>

              <TabsTrigger
                value="logbook"
                className="relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm sm:min-h-0 sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-none sm:rounded-t-lg sm:px-3 sm:py-2 sm:text-sm sm:data-[state=active]:bg-primary/5 sm:data-[state=active]:shadow-none"
              >
                <div className="relative flex items-center justify-center">
                  <BookOpen className="h-4 w-4" />
                  {data.logbookEntries.length > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[9px] font-semibold tabular-nums text-white sm:hidden">
                      {data.logbookEntries.length}
                    </span>
                  ) : null}
                </div>
                <span className="truncate sm:hidden">Logbook</span>
                <span className="hidden sm:inline">Buku Logbook</span>
                {data.logbookEntries.length > 0 ? (
                  <Badge variant="secondary" className="hidden h-5 min-w-5 rounded-full px-1.5 text-[11px] sm:inline-flex">
                    {data.logbookEntries.length}
                  </Badge>
                ) : null}
              </TabsTrigger>

              <TabsTrigger
                value="schedule"
                className="relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm sm:min-h-0 sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-none sm:rounded-t-lg sm:px-3 sm:py-2 sm:text-sm sm:data-[state=active]:bg-primary/5 sm:data-[state=active]:shadow-none"
              >
                <div className="relative flex items-center justify-center">
                  <CalendarDays className="h-4 w-4" />
                  {data.autoSessions.length > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1 text-[9px] font-semibold tabular-nums text-secondary-foreground sm:hidden">
                      {data.autoSessions.length}
                    </span>
                  ) : null}
                </div>
                <span className="truncate sm:hidden">Jadwal</span>
                <span className="hidden sm:inline">Jadwal Kelas {periodLabel}</span>
                {data.autoSessions.length > 0 ? (
                  <Badge variant="secondary" className="hidden h-5 min-w-5 rounded-full px-1.5 text-[11px] sm:inline-flex">
                    {data.autoSessions.length}
                  </Badge>
                ) : null}
              </TabsTrigger>

              <TabsTrigger
                value="audit"
                className="relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm sm:min-h-0 sm:flex-none sm:flex-row sm:gap-1.5 sm:rounded-none sm:rounded-t-lg sm:px-3 sm:py-2 sm:text-sm sm:data-[state=active]:bg-primary/5 sm:data-[state=active]:shadow-none"
              >
                <History className="h-4 w-4" />
                <span className="truncate">Riwayat</span>
              </TabsTrigger>
            </TabsList>
          </div>

          {/* TAB 1: BRIEFING & DISKUSI */}
          <TabsContent value="briefing" className="mt-0 space-y-4">
            {/* Pinned Main Briefing Note */}
            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Catatan Utama Briefing (Pinned)
                </h3>
                {data.canWrite && !editingSummary ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs print:hidden"
                    onClick={() => { setSummaryTitle(data.briefing?.title ?? data.defaultTitle); setSummaryNote(data.briefing?.summaryNote ?? ""); setEditingSummary(true); }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {data.briefing?.summaryNote ? "Edit" : "Tulis Catatan Utama"}
                  </Button>
                ) : null}
              </div>

              {editingSummary ? (
                <form onSubmit={handleSaveSummary} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Judul Periode</Label>
                    <Input
                      value={summaryTitle}
                      onChange={(e) => setSummaryTitle(e.target.value)}
                      placeholder={data.defaultTitle}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Instruksi / Catatan Penting untuk Tim Kursus</Label>
                    <HtmlEditor
                      value={summaryNote}
                      onChange={setSummaryNote}
                      placeholder="Contoh: Mohon keluarkan pengajar di room MS Teams setiap pergantian pengajar. Gunakan bullet/numbering atau ketik @ untuk mention staf..."
                      minHeight={130}
                      maxHeight={260}
                      mentionOptions={staffMentionOptions}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingSummary(false)}
                    >
                      Batal
                    </Button>
                    <Button type="submit" size="sm" disabled={isPending}>
                      {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Simpan
                    </Button>
                  </div>
                </form>
              ) : data.briefing?.summaryNote ? (
                <RichContent content={data.briefing.summaryNote} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Belum ada catatan utama yang disematkan. Klik &ldquo;Tulis Catatan Utama&rdquo; untuk menyematkan instruksi penting periode ini.
                </p>
              )}
            </div>

            {/* Discussion Composer (INTRA-like familiar flow with @mention + attachment) */}
            {data.canWrite ? (
            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm print:hidden">
              <form onSubmit={handlePostComment} className="space-y-3">
                {replyTo ? (
                  <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
                    <span>
                      Membalas <strong className="text-foreground">{replyTo.authorName}</strong>:{" "}
                      &ldquo;{announcementHtmlToText(replyTo.content).slice(0, 60)}&rdquo;
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                <HtmlEditor
                  value={commentText}
                  onChange={setCommentText}
                  placeholder="Tulis catatan koordinasi (Bold, Italic, Bullet & Numbering)... Ketik @ langsung di editor untuk menyebut staf."
                  minHeight={110}
                  maxHeight={240}
                  mentionOptions={staffMentionOptions}
                />

                {commentAttachment ? (
                  <div className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs">
                    <Paperclip className="h-3.5 w-3.5 text-primary" />
                    <span className="max-w-xs truncate">{commentAttachment.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setCommentAttachment(null)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={commentFileRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        void handleFileUpload(e.target.files?.[0], "comment");
                        e.target.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingCommentFile}
                      onClick={() => commentFileRef.current?.click()}
                    >
                      {uploadingCommentFile ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Paperclip className="h-4 w-4" />
                      )}
                      Lampirkan File
                    </Button>
                    <Popover open={mentionPickerOpen} onOpenChange={setMentionPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button type="button" variant="outline" size="sm">
                          <AtSign className="h-4 w-4" />
                          Mention Staf
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-64 p-2">
                        <Input
                          value={mentionSearch}
                          onChange={(e) => setMentionSearch(e.target.value)}
                          placeholder="Cari nama staf..."
                          className="mb-2 h-8 text-xs"
                        />
                        <div className="max-h-48 space-y-0.5 overflow-y-auto">
                          {mentionCandidates.length === 0 ? (
                            <p className="px-2 py-2 text-xs text-muted-foreground">
                              Staf tidak ditemukan.
                            </p>
                          ) : (
                            mentionCandidates.map((staff) => (
                              <button
                                key={staff.id}
                                type="button"
                                onClick={() => insertMention(staff.namaLengkap)}
                                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted"
                              >
                                @{staff.namaLengkap}
                              </button>
                            ))
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isPending || !announcementHtmlToText(commentText)}
                  >
                    {isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Kirim Catatan
                  </Button>
                </div>
              </form>
            </div>

            ) : null}
            {/* Discussion Feed */}
            <div className="space-y-3">
              {rootComments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/70 bg-card/50 p-8 text-center text-sm text-muted-foreground">
                  Belum ada catatan koordinasi untuk periode ini.
                </div>
              ) : (
                rootComments.map((comment) => {
                  const replies = repliesByParent.get(comment.id) ?? [];
                  const canDelete =
                    data.canWrite && (comment.authorId === data.currentUserId || data.canManage);
                  return (
                    <div
                      key={comment.id}
                      className="rounded-xl border border-border/60 bg-card p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {comment.authorName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(comment.createdAt), {
                              addSuffix: true,
                              locale: idLocale,
                            })}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 print:hidden">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-muted-foreground"
                            disabled={!data.canWrite}
                            onClick={() => setReplyTo(comment)}
                          >
                            <Reply className="h-3.5 w-3.5" />
                            Balas
                          </Button>
                          {canDelete ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => setDeletingCommentId(comment.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-2.5">
                        <RichContent content={comment.content} />
                      </div>

                      {comment.attachmentUrl ? (
                        <a
                          href={comment.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs font-medium text-primary hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {comment.attachmentName ?? "Lihat Lampiran"}
                        </a>
                      ) : null}

                      {replies.length > 0 ? (
                        <div className="mt-3 space-y-2 border-l-2 border-border/70 pl-3.5">
                          {replies.map((reply) => (
                            <div
                              key={reply.id}
                              className="rounded-lg bg-muted/30 p-3 text-sm"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  {reply.authorName}{" "}
                                  <span className="font-normal text-muted-foreground">
                                    ·{" "}
                                    {formatDistanceToNow(new Date(reply.createdAt), {
                                      addSuffix: true,
                                      locale: idLocale,
                                    })}
                                  </span>
                                </span>
                                {data.canWrite && (reply.authorId === data.currentUserId || data.canManage) ? (
                                  <button
                                    type="button"
                                    onClick={() => setDeletingCommentId(reply.id)}
                                    className="text-muted-foreground hover:text-destructive print:hidden"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                ) : null}
                              </div>
                              <div className="mt-1">
                                <RichContent content={reply.content} className="text-xs" />
                              </div>
                              {reply.attachmentUrl ? (
                                <a
                                  href={reply.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                >
                                  <Paperclip className="h-3 w-3" />
                                  {reply.attachmentName ?? "Lampiran"}
                                </a>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </TabsContent>

          {/* TAB 2: BUKU LOGBOOK KEJADIAN */}
          <TabsContent value="logbook" className="mt-0 space-y-4">
            {/* Quick Logbook Entry Form */}
            {data.canWrite ? (
            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm print:hidden">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Catat Entri Logbook {periodLabel}
              </h3>
              <form onSubmit={handleAddLogbook} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1">
                    <Label className="text-xs">Hari / Tanggal</Label>
                    <Select value={logDate} onValueChange={setLogDate}>
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: isWeekend ? 2 : 5 }, (_, i) => shiftIsoDate(data.weekendStartDate, i)).map((date) => (
                          <SelectItem key={date} value={date}>{new Intl.DateTimeFormat("id-ID", { weekday: "long", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"))} ({formatTanggal(date)})</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Jam</Label>
                    <Input
                      type="time"
                      value={logTime}
                      onChange={(e) => setLogTime(e.target.value)}
                      className="h-9 w-full text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Kategori</Label>
                    <Select
                      value={logKategori}
                      onValueChange={(v) => setLogKategori(v as LogbookKategori)}
                    >
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(KATEGORI_META) as LogbookKategori[]).map((k) => (
                          <SelectItem key={k} value={k}>
                            {KATEGORI_META[k].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Status Tindak Lanjut</Label>
                    <Select
                      value={logStatus}
                      onValueChange={(v) => setLogStatus(v as LogbookStatus)}
                    >
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="selesai">Selesai di tempat</SelectItem>
                        <SelectItem value="perlu_followup">Perlu Follow-up Senin</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Kelas Terkait (Opsional)</Label>
                    <Select value={logKelas} onValueChange={setLogKelas}>
                      <SelectTrigger className="h-9 w-full text-xs">
                        <SelectValue placeholder="Pilih kelas..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Umum / Semua Kelas</SelectItem>
                        {uniqueClassNames.map((nama) => (
                          <SelectItem key={nama} value={nama}>
                            {nama}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Lokasi / Cabang (Opsional)</Label>
                    <Input
                      value={logLokasi}
                      onChange={(e) => setLogLokasi(e.target.value)}
                      placeholder="Contoh: Tebet, Bekasi, Online MS Teams"
                      className="h-9 w-full text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Kejadian / Laporan Lapangan</Label>
                  <HtmlEditor
                    value={logDeskripsi}
                    onChange={setLogDeskripsi}
                    placeholder="Contoh: Pengajar terlambat 15 menit karena kendala login MS Teams, sudah dibantu masuk room dan kelas berjalan lancar. Bisa pakai bullet/numbering, bold, italic, atau @mention."
                    minHeight={110}
                    maxHeight={240}
                    mentionOptions={staffMentionOptions}
                  />
                </div>

                {logAttachment ? (
                  <div className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs">
                    <Paperclip className="h-3.5 w-3.5 text-primary" />
                    <span className="max-w-xs truncate">{logAttachment.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setLogAttachment(null)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <input
                      ref={logFileRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        void handleFileUpload(e.target.files?.[0], "logbook");
                        e.target.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploadingLogFile}
                      onClick={() => logFileRef.current?.click()}
                    >
                      {uploadingLogFile ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Paperclip className="h-4 w-4" />
                      )}
                      Foto / Bukti
                    </Button>
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isPending || !announcementHtmlToText(logDeskripsi)}
                  >
                    {isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Catat ke Logbook
                  </Button>
                </div>
              </form>
            </div>

            ) : null}
            {/* Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex flex-wrap gap-1.5">
                {(["all", "perlu_followup", "selesai"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setLogFilterStatus(st)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${logFilterStatus === st
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    {st === "all"
                      ? `Semua (${data.logbookEntries.length})`
                      : st === "perlu_followup"
                        ? `Perlu Follow-up (${openFollowups.length})`
                        : `Selesai (${data.logbookEntries.length - openFollowups.length})`}
                  </button>
                ))}
              </div>
              <Select
                value={logFilterKategori}
                onValueChange={(v) => setLogFilterKategori(v as "all" | LogbookKategori)}
              >
                <SelectTrigger className="h-8 w-44 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Kategori</SelectItem>
                  {(Object.keys(KATEGORI_META) as LogbookKategori[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {KATEGORI_META[k].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Logbook Timeline List */}
            {filteredLogbook.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/70 bg-card/50 p-8 text-center text-sm text-muted-foreground">
                Belum ada entri logbook yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredLogbook.map((entry) => {
                  const meta = KATEGORI_META[entry.kategori] ?? KATEGORI_META.lainnya;
                  const isFollowup = entry.status === "perlu_followup";
                  return (
                    <div
                      key={entry.id}
                      className={`rounded-xl border p-4 shadow-sm ${isFollowup
                          ? "border-amber-300/80 bg-amber-50/30 dark:border-amber-800/70 dark:bg-amber-950/20"
                          : "border-border/60 bg-card"
                        }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={meta.badgeClass}>
                            {meta.label}
                          </Badge>
                          {isFollowup ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-200"
                            >
                              <AlertCircle className="h-3 w-3" />
                              Perlu Follow-up Senin
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Selesai
                            </Badge>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {formatTanggal(entry.eventDate)}
                            {entry.eventTime ? ` · ${entry.eventTime}` : ""}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 print:hidden">
                          {isFollowup && data.canWrite ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs"
                              onClick={() => {
                                setResolvingEntry(entry);
                                setResolutionNote("");
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              Selesaikan
                            </Button>
                          ) : null}
                          {data.canWrite && (entry.createdBy === data.currentUserId || data.canManage) ? (
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => setDeletingLogId(entry.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      {(entry.kelasNama || entry.lokasi) ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-foreground">
                          {entry.kelasNama ? <span>{entry.kelasNama}</span> : null}
                          {entry.lokasi ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <MapPin className="h-3 w-3" />
                              {entry.lokasi}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-1.5">
                        <RichContent content={entry.deskripsi} />
                      </div>

                      {entry.attachmentUrl ? (
                        <a
                          href={entry.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-background/80 px-2.5 py-1 text-xs font-medium text-primary hover:underline"
                        >
                          <Paperclip className="h-3 w-3" />
                          {entry.attachmentName ?? "Lihat Bukti"}
                        </a>
                      ) : null}

                      {entry.followupResolvedAt ? (
                        <div className="mt-2.5 rounded-lg border border-emerald-200/70 bg-emerald-50/40 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                          <strong>Tindak lanjut selesai</strong> oleh{" "}
                          {entry.followupResolvedByName ?? "Admin"}
                          {entry.followupResolutionNote
                            ? `: ${entry.followupResolutionNote}`
                            : ""}
                        </div>
                      ) : null}

                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Dicatat oleh <span className="font-medium">{entry.createdByName}</span> ·{" "}
                        {formatDistanceToNow(new Date(entry.createdAt), {
                          addSuffix: true,
                          locale: idLocale,
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* TAB 3: JADWAL KELAS WEEKEND OTOMATIS */}
          <TabsContent value="schedule" className="mt-0 space-y-4">
            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Kelas & Ujian Berlangsung ({data.autoSessions.length})
                </h3>
                <Link
                  href="/jadwal-otomatis"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Buka Kelas & Sesi →
                </Link>
              </div>
              {data.autoSessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Tidak ada sesi kelas atau ujian yang terjadwal pada akhir pekan ini.
                </p>
              ) : (
                <div className="divide-y divide-border/50">
                  {data.autoSessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-foreground">
                            {s.namaKelas}
                          </span>
                          <Badge variant="secondary" className="text-[11px]">
                            {s.program}
                          </Badge>
                          {s.isExamDay ? (
                            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[11px] text-amber-800">
                              Ujian
                            </Badge>
                          ) : null}
                        </div>
                        {s.materi ? (
                          <p className="truncate text-xs text-muted-foreground">{s.materi}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>
                          {formatTanggal(s.tanggal)} · {s.jamMulai}–{s.jamSelesai}
                        </span>
                        <Badge variant="outline" className="text-[11px]">
                          {s.lokasi || s.mode}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          {/* TAB 4: RIWAYAT / AUDIT LOG */}
          <TabsContent value="audit" className="mt-0">
            <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Riwayat Aktivitas Briefing & Logbook
              </h3>
              {data.activityLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada riwayat aktivitas untuk periode ini.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.activityLogs.map((log) => (
                    <div key={log.id} className="flex items-start gap-2.5 text-sm">
                      <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary/60" />
                      <div className="min-w-0 flex-1">
                        <p className="leading-snug">
                          <span className="font-medium text-foreground">{log.userName}</span>{" "}
                          <span className="text-muted-foreground">
                            {formatAuditActionLabel(log.aksi)}
                          </span>
                        </p>
                        {log.detail ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">{log.detail}</p>
                        ) : null}
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {formatDistanceToNow(new Date(log.createdAt), {
                            addSuffix: true,
                            locale: idLocale,
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {/* Right Sidebar: Confirmations & Weekend Archive */}
        <aside className="space-y-4 print:hidden">
          {isWeekend ? (
          <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              PIC Staf Admin Weekend
            </h3>
            {data.canManage ? (
              <div className="space-y-1.5">
                <Select
                  value={data.picUser?.id ?? "__none__"}
                  onValueChange={handleChangePic}
                  disabled={isPending}
                >
                  <SelectTrigger className="h-9 w-full text-xs">
                    <SelectValue placeholder="Pilih PIC Staf Weekend..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Belum ditentukan</SelectItem>
                    {data.staffOptions.map((staff) => (
                      <SelectItem key={staff.id} value={staff.id}>
                        {staff.namaLengkap}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Hanya PIC terpilih yang dapat klik &ldquo;Konfirmasi Siap Bertugas&rdquo;. Pilihan ini otomatis jadi default weekend berikutnya.
                </p>
              </div>
            ) : (
              <p className="text-sm font-medium text-foreground">
                {data.picUser ? data.picUser.namaLengkap : "Belum ditentukan"}
              </p>
            )}

            {data.picUser ? (
              <div className="mt-3 rounded-lg border border-border/50 bg-muted/20 px-3 py-2">
                {picAck ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Siap Bertugas
                      </span>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    </div>
                    {picAck.note ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">{picAck.note}</p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Dikonfirmasi{" "}
                      {formatDistanceToNow(new Date(picAck.acknowledgedAt), {
                        addSuffix: true,
                        locale: idLocale,
                      })}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Menunggu konfirmasi siap bertugas dari {data.picUser.namaLengkap}.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          ) : null}
          <div className="rounded-xl border border-border/60 bg-card p-4 shadow-sm">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Arsip {periodLabel}
            </h3>
            {data.recentWeekends.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Riwayat periode akan muncul di sini setelah ada catatan pertama.
              </p>
            ) : (
              <div className="space-y-1.5">
                {data.recentWeekends.map((w) => {
                  const isCurrent = w.weekendStartDate === data.weekendStartDate;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => navigateWeekend(w.weekendStartDate)}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${isCurrent
                          ? "border-primary/50 bg-primary/5"
                          : "border-border/50 hover:bg-muted/40"
                        }`}
                    >
                      <p className="truncate text-xs font-semibold text-foreground">
                        {formatTanggal(w.weekendStartDate)} – {formatTanggal(w.weekendEndDate)}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{w.commentCount} catatan</span>
                        <span>·</span>
                        <span>{w.logbookCount} log</span>
                        {w.openFollowupCount > 0 ? (
                          <span className="font-semibold text-amber-600">
                            · {w.openFollowupCount} follow-up
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {(data.hasMoreArchive || data.archivePage > 1) && (
              <div className="mt-3 flex justify-between gap-2">
                <Button size="sm" variant="outline" disabled={isPending || data.archivePage <= 1} onClick={() => navigateWeekend(data.weekendStartDate, data.periodType, data.carryPage, data.archivePage - 1)}>Baru</Button>
                <Button size="sm" variant="outline" disabled={isPending || !data.hasMoreArchive} onClick={() => navigateWeekend(data.weekendStartDate, data.periodType, data.carryPage, data.archivePage + 1)}>Lama</Button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Acknowledge Dialog */}
      <Dialog open={ackDialogOpen} onOpenChange={setAckDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Siap Bertugas</DialogTitle>
            <DialogDescription>
              Tandai bahwa Anda telah membaca briefing dan siap bertugas pada akhir pekan ini.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAckSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ack-note">Catatan Singkat (Opsional)</Label>
              <Input
                id="ack-note"
                value={ackNote}
                onChange={(e) => setAckNote(e.target.value)}
                placeholder="Contoh: Siap bertugas di cabang Tebet"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAckDialogOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Konfirmasi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Resolve Follow-up Dialog */}
      <Dialog
        open={Boolean(resolvingEntry)}
        onOpenChange={(open) => {
          if (!open) setResolvingEntry(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Selesaikan Tindak Lanjut</DialogTitle>
            <DialogDescription>
              Catat hasil tindak lanjut untuk entri logbook ini agar statusnya berubah menjadi Selesai.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleResolveFollowup} className="space-y-4">
            <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
              {resolvingEntry ? announcementHtmlToText(resolvingEntry.deskripsi) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="resolution-note">Catatan Penyelesaian</Label>
              <Textarea
                id="resolution-note"
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                rows={3}
                placeholder="Contoh: Sudah dikoordinasikan dengan tim IT & akun MS Teams pengajar telah direset."
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setResolvingEntry(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Tandai Selesai
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Comment AlertDialog */}
      <AlertDialog
        open={Boolean(deletingCommentId)}
        onOpenChange={(open) => {
          if (!open) setDeletingCommentId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Catatan?</AlertDialogTitle>
            <AlertDialogDescription>
              Catatan diskusi ini akan dihapus permanen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteCommentConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Logbook Entry AlertDialog */}
      <AlertDialog
        open={Boolean(deletingLogId)}
        onOpenChange={(open) => {
          if (!open) setDeletingLogId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Entri Logbook?</AlertDialogTitle>
            <AlertDialogDescription>
              Entri logbook ini akan dihapus permanen dari logbook periode ini.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteLogConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
