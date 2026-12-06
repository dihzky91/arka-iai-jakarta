"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { CalendarClock, FileText, Paperclip, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { HtmlEditor } from "@/components/ui/html-editor";
import { tryDirectHostedUpload } from "@/lib/storage/client-upload";
import { emitNotificationsUpdated } from "@/lib/notifications";
import {
  addDaysToIsoDate,
  buildScheduleAnnouncementTitle,
  buildScheduleMemoHtml,
} from "@/lib/announcements/scheduleTemplate";
import {
  createAnnouncement,
  uploadAnnouncementAttachment,
  updateAnnouncement,
  type AnnouncementManageRow,
  type AnnouncementScheduleClassOption,
} from "@/server/actions/announcements";

type RoleOption = "admin" | "staff" | "pejabat" | "viewer";
type AnnouncementMode = "general" | "schedule";

export type AnnouncementSchedulePreset = {
  kelasIds?: string[];
  includePengawas?: boolean;
  includeAdminJaga?: boolean;
};

const ROLE_OPTIONS: Array<{ id: RoleOption; label: string }> = [
  { id: "admin", label: "Admin" },
  { id: "staff", label: "Staff" },
  { id: "pejabat", label: "Pejabat" },
  { id: "viewer", label: "Viewer" },
];

interface AnnouncementFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initialData?: AnnouncementManageRow | null;
  divisiOptions: Array<{ id: number; nama: string }>;
  scheduleKelasOptions?: AnnouncementScheduleClassOption[];
  initialSchedulePreset?: AnnouncementSchedulePreset | null;
  onSuccess?: () => void;
}

type FormState = {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  all: boolean;
  roles: RoleOption[];
  divisiIds: number[];
  attachments: AnnouncementManageRow["attachments"];
  isPinned: boolean;
  requiresAck: boolean;
  status: "draft" | "published";
  kelasIds: string[];
  includePengawas: boolean;
  includeAdminJaga: boolean;
};

function getTodayIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function AnnouncementForm({
  open,
  onOpenChange,
  mode,
  initialData,
  divisiOptions,
  scheduleKelasOptions = [],
  initialSchedulePreset = null,
  onSuccess,
}: AnnouncementFormProps) {
  const [isPending, startTransition] = useTransition();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [announcementType, setAnnouncementType] = useState<AnnouncementMode>("general");
  const [kelasSearch, setKelasSearch] = useState("");
  const [titleEditedManually, setTitleEditedManually] = useState(false);
  const [descEditedManually, setDescEditedManually] = useState(false);
  const [endDateEditedManually, setEndDateEditedManually] = useState(false);

  const [form, setForm] = useState<FormState>({
    title: "",
    description: "",
    startDate: getTodayIso(),
    endDate: getTodayIso(),
    all: true,
    roles: [],
    divisiIds: [],
    attachments: [],
    isPinned: false,
    requiresAck: false,
    status: "published",
    kelasIds: [],
    includePengawas: true,
    includeAdminJaga: false,
  });

  const kelasNameMap = useMemo(
    () => new Map(scheduleKelasOptions.map((k) => [k.id, k.namaKelas])),
    [scheduleKelasOptions],
  );

  const filteredKelasOptions = useMemo(() => {
    const q = kelasSearch.trim().toLowerCase();
    if (!q) return scheduleKelasOptions;
    return scheduleKelasOptions.filter(
      (k) =>
        k.namaKelas.toLowerCase().includes(q) ||
        k.program.toLowerCase().includes(q) ||
        k.tipe.toLowerCase().includes(q) ||
        k.mode.toLowerCase().includes(q),
    );
  }, [scheduleKelasOptions, kelasSearch]);

  const selectedKelasItems = useMemo(
    () => scheduleKelasOptions.filter((k) => form.kelasIds.includes(k.id)),
    [scheduleKelasOptions, form.kelasIds],
  );
  const selectedHasUjian = useMemo(
    () => selectedKelasItems.some((k) => k.jumlahUjian > 0),
    [selectedKelasItems],
  );
  const selectedHasAdminJaga = useMemo(
    () => selectedKelasItems.some((k) => k.jumlahAdminJaga > 0),
    [selectedKelasItems],
  );

  useEffect(() => {
    if (!open) return;

    const today = getTodayIso();
    setKelasSearch("");
    setSelectedFiles([]);

    if (mode === "edit" && initialData) {
      const linked = initialData.linkedSchedule;
      setAnnouncementType(linked ? "schedule" : "general");
      setTitleEditedManually(true);
      setDescEditedManually(true);
      setEndDateEditedManually(true);
      setForm({
        title: initialData.title,
        description: initialData.description,
        startDate: initialData.startDate,
        endDate: initialData.endDate,
        all: initialData.audience.all,
        roles: initialData.audience.roles,
        divisiIds: initialData.audience.divisiIds,
        attachments: initialData.attachments ?? [],
        isPinned: initialData.isPinned,
        requiresAck: initialData.requiresAck,
        status: initialData.status,
        kelasIds: linked?.kelasIds ?? [],
        includePengawas: linked?.includePengawas ?? true,
        includeAdminJaga: linked?.includeAdminJaga ?? false,
      });
      return;
    }

    if (initialSchedulePreset) {
      const presetKelasIds = (initialSchedulePreset.kelasIds ?? []).filter((id) =>
        scheduleKelasOptions.some((k) => k.id === id),
      );
      const presetItems = scheduleKelasOptions.filter((k) =>
        presetKelasIds.includes(k.id),
      );
      const presetHasUjian = presetItems.some((k) => k.jumlahUjian > 0);
      const presetHasAdminJaga = presetItems.some((k) => k.jumlahAdminJaga > 0);

      const includePengawas =
        presetKelasIds.length > 0
          ? presetHasUjian && (initialSchedulePreset.includePengawas ?? true)
          : (initialSchedulePreset.includePengawas ?? true);
      const includeAdminJaga =
        presetKelasIds.length > 0
          ? presetHasAdminJaga &&
            (initialSchedulePreset.includeAdminJaga ?? presetHasAdminJaga)
          : (initialSchedulePreset.includeAdminJaga ?? false);

      const kelasNames = presetKelasIds
        .map((id) => scheduleKelasOptions.find((k) => k.id === id)?.namaKelas ?? "")
        .filter(Boolean);
      const autoTitle =
        presetKelasIds.length > 0
          ? buildScheduleAnnouncementTitle({
              kelasNames,
              includePengawas,
              includeAdminJaga,
            })
          : "";
      const autoDesc =
        presetKelasIds.length > 0
          ? buildScheduleMemoHtml({
              title: autoTitle,
              dateIso: today,
              includePengawas,
              includeAdminJaga,
              signature: "ME",
            })
          : "";

      setAnnouncementType("schedule");
      setTitleEditedManually(false);
      setDescEditedManually(false);
      setEndDateEditedManually(false);
      setForm({
        title: autoTitle,
        description: autoDesc,
        startDate: today,
        endDate: addDaysToIsoDate(today, 30),
        all: true,
        roles: [],
        divisiIds: [],
        attachments: [],
        isPinned: false,
        requiresAck: false,
        status: "published",
        kelasIds: presetKelasIds,
        includePengawas,
        includeAdminJaga,
      });
      return;
    }

    setAnnouncementType("general");
    setTitleEditedManually(false);
    setDescEditedManually(false);
    setEndDateEditedManually(false);
    setForm({
      title: "",
      description: "",
      startDate: today,
      endDate: today,
      all: true,
      roles: [],
      divisiIds: [],
      attachments: [],
      isPinned: false,
      requiresAck: false,
      status: "published",
      kelasIds: [],
      includePengawas: true,
      includeAdminJaga: false,
    });
  }, [open, mode, initialData, initialSchedulePreset, scheduleKelasOptions]);

  function applyScheduleTemplate(
    nextState: Pick<
      FormState,
      "kelasIds" | "includePengawas" | "includeAdminJaga" | "startDate"
    >,
    options?: { forceTitle?: boolean; forceDesc?: boolean },
  ) {
    const kelasNames = nextState.kelasIds
      .map((id) => kelasNameMap.get(id) ?? "")
      .filter(Boolean);
    const autoTitle = buildScheduleAnnouncementTitle({
      kelasNames,
      includePengawas: nextState.includePengawas,
      includeAdminJaga: nextState.includeAdminJaga,
    });

    setForm((prev) => {
      const nextTitle =
        options?.forceTitle || !titleEditedManually ? autoTitle : prev.title;
      const nextDesc =
        options?.forceDesc || !descEditedManually
          ? buildScheduleMemoHtml({
              title: nextTitle || autoTitle,
              dateIso: nextState.startDate,
              includePengawas: nextState.includePengawas,
              includeAdminJaga: nextState.includeAdminJaga,
              signature: "ME",
            })
          : prev.description;

      return {
        ...prev,
        ...nextState,
        title: nextTitle,
        description: nextDesc,
      };
    });
  }

  function handleSwitchMode(nextMode: AnnouncementMode) {
    setAnnouncementType(nextMode);
    if (nextMode === "schedule") {
      setForm((prev) => {
        const nextEndDate = endDateEditedManually
          ? prev.endDate
          : addDaysToIsoDate(prev.startDate, 30);
        return {
          ...prev,
          endDate: nextEndDate,
          all: true,
          roles: [],
          divisiIds: [],
        };
      });
    }
  }

  function toggleKelas(kelasId: string, checked: boolean) {
    const nextKelasIds = checked
      ? Array.from(new Set([...form.kelasIds, kelasId]))
      : form.kelasIds.filter((id) => id !== kelasId);

    if (nextKelasIds.length === 0) {
      setForm((prev) => ({ ...prev, kelasIds: [] }));
      return;
    }

    const nextItems = scheduleKelasOptions.filter((k) =>
      nextKelasIds.includes(k.id),
    );
    const nextHasUjian = nextItems.some((k) => k.jumlahUjian > 0);
    const nextHasAdminJaga = nextItems.some((k) => k.jumlahAdminJaga > 0);

    // Auto-detect cerdas: Admin Jaga otomatis aktif jika kelas terpilih memiliki jadwal admin jaga aktif
    // (umumnya kelas Offline Reguler Sore / Reguler Ekstra) dan otomatis nonaktif jika tidak ada.
    const nextIncludePengawas = nextHasUjian
      ? form.kelasIds.length === 0
        ? true
        : form.includePengawas || !nextHasAdminJaga
      : false;
    const nextIncludeAdminJaga = nextHasAdminJaga;

    applyScheduleTemplate({
      kelasIds: nextKelasIds,
      includePengawas: nextIncludePengawas,
      includeAdminJaga: nextIncludeAdminJaga,
      startDate: form.startDate,
    });
  }

  function toggleScheduleKind(kind: "pengawas" | "adminJaga", checked: boolean) {
    const nextPengawas = kind === "pengawas" ? checked : form.includePengawas;
    const nextAdminJaga = kind === "adminJaga" ? checked : form.includeAdminJaga;

    if (form.kelasIds.length === 0) {
      setForm((prev) => ({
        ...prev,
        includePengawas: nextPengawas,
        includeAdminJaga: nextAdminJaga,
      }));
      return;
    }

    applyScheduleTemplate({
      kelasIds: form.kelasIds,
      includePengawas: nextPengawas,
      includeAdminJaga: nextAdminJaga,
      startDate: form.startDate,
    });
  }

  function handleRegenerateTemplate() {
    if (form.kelasIds.length === 0) {
      toast.info("Pilih minimal satu kelas terlebih dahulu.");
      return;
    }
    if (!form.includePengawas && !form.includeAdminJaga) {
      toast.info("Pilih minimal satu jenis jadwal.");
      return;
    }
    setTitleEditedManually(false);
    setDescEditedManually(false);
    applyScheduleTemplate(
      {
        kelasIds: form.kelasIds,
        includePengawas: form.includePengawas,
        includeAdminJaga: form.includeAdminJaga,
        startDate: form.startDate,
      },
      { forceTitle: true, forceDesc: true },
    );
    toast.success("Judul dan template memo berhasil diperbarui.");
  }

  const canSubmit = useMemo(() => {
    if (!form.title.trim() || !form.description.trim()) return false;
    if (!form.startDate || !form.endDate) return false;
    if (!form.all && form.roles.length === 0 && form.divisiIds.length === 0) {
      return false;
    }
    if (announcementType === "schedule") {
      if (form.kelasIds.length === 0) return false;
      if (!form.includePengawas && !form.includeAdminJaga) return false;
    }
    return true;
  }, [form, announcementType]);

  function toggleRole(role: RoleOption, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      roles: checked
        ? Array.from(new Set([...prev.roles, role]))
        : prev.roles.filter((item) => item !== role),
    }));
  }

  function toggleDivisi(divisiId: number, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      divisiIds: checked
        ? Array.from(new Set([...prev.divisiIds, divisiId]))
        : prev.divisiIds.filter((item) => item !== divisiId),
    }));
  }

  function handleSubmit() {
    if (!canSubmit) return;
    startTransition(async () => {
      try {
        const mergedAttachments = [...form.attachments];

        for (const file of selectedFiles) {
          const direct = await tryDirectHostedUpload({
            file,
            folder: "announcements/attachments",
          });
          if (direct) {
            mergedAttachments.push({
              url: direct.url,
              fileName: direct.fileName,
              contentType: direct.contentType,
              size: direct.size,
            });
          } else {
            const dataUrl = await fileToDataUrl(file);
            const uploaded = await uploadAnnouncementAttachment({
              fileName: file.name,
              contentType: file.type || "application/octet-stream",
              dataUrl,
            });
            mergedAttachments.push(uploaded.data);
          }
        }

        const payload = {
          title: form.title.trim(),
          description: form.description.trim(),
          startDate: form.startDate,
          endDate: form.endDate,
          audience: {
            all: form.all,
            roles: form.roles,
            divisiIds: form.divisiIds,
          },
          attachments: mergedAttachments,
          linkedSchedule:
            announcementType === "schedule"
              ? {
                  kelasIds: form.kelasIds,
                  includePengawas: form.includePengawas,
                  includeAdminJaga: form.includeAdminJaga,
                }
              : null,
          isPinned: form.isPinned,
          requiresAck: form.requiresAck,
          status: form.status,
        };

        const result =
          mode === "edit" && initialData
            ? await updateAnnouncement({ id: initialData.id, ...payload })
            : await createAnnouncement(payload);

        if (!result.ok) {
          toast.error("error" in result ? result.error : "Gagal menyimpan pengumuman.");
          return;
        }

        emitNotificationsUpdated();
        toast.success(
          mode === "edit"
            ? "Pengumuman berhasil diperbarui."
            : "Pengumuman berhasil dipublikasikan.",
        );
        onOpenChange(false);
        onSuccess?.();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Upload lampiran atau simpan pengumuman gagal.",
        );
      }
    });
  }

  function handlePickFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const picked = Array.from(fileList);

    setSelectedFiles((prev) => {
      const next = [...prev];
      for (const file of picked) {
        const exists = next.some(
          (current) =>
            current.name === file.name &&
            current.size === file.size &&
            current.lastModified === file.lastModified,
        );
        if (!exists) next.push(file);
      }
      return next;
    });
  }

  function removeAttachment(url: string) {
    setForm((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((item) => item.url !== url),
    }));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {mode === "edit" ? "Ubah Pengumuman" : "Buat Pengumuman"}
          </DialogTitle>
          <DialogDescription>
            Publikasikan informasi internal untuk role atau divisi yang dituju.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto space-y-4 pr-1">
          {/* Pemilih Jenis Pengumuman */}
          {scheduleKelasOptions.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border/60 bg-muted/30 p-1.5">
              <button
                type="button"
                onClick={() => handleSwitchMode("general")}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                  announcementType === "general"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileText className="h-4 w-4" />
                Pengumuman Umum
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("schedule")}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                  announcementType === "schedule"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <CalendarClock className="h-4 w-4" />
                Jadwal Pengawas &amp; Admin Jaga
              </button>
            </div>
          ) : null}

          {/* Panel Khusus Jadwal Pengawas & Admin Jaga */}
          {announcementType === "schedule" ? (
            <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Tautkan Jadwal dari ARKA
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tabel jadwal live &amp; tombol unduh PDF akan tampil otomatis di pengumuman.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRegenerateTemplate}
                  className="h-8 gap-1.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Generate Ulang Memo
                </Button>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-4">
                  <label
                    className={`flex items-center gap-2 text-sm font-medium ${
                      form.kelasIds.length > 0 && !selectedHasUjian
                        ? "text-muted-foreground"
                        : "text-foreground"
                    }`}
                  >
                    <Checkbox
                      checked={form.includePengawas}
                      disabled={form.kelasIds.length > 0 && !selectedHasUjian}
                      onCheckedChange={(v) =>
                        toggleScheduleKind("pengawas", v === true)
                      }
                    />
                    Jadwal Pengawas Ujian
                  </label>
                  <label
                    className={`flex items-center gap-2 text-sm font-medium ${
                      form.kelasIds.length > 0 && !selectedHasAdminJaga
                        ? "text-muted-foreground"
                        : "text-foreground"
                    }`}
                  >
                    <Checkbox
                      checked={form.includeAdminJaga}
                      disabled={form.kelasIds.length > 0 && !selectedHasAdminJaga}
                      onCheckedChange={(v) =>
                        toggleScheduleKind("adminJaga", v === true)
                      }
                    />
                    Jadwal Lembur Admin (Admin Jaga)
                  </label>
                </div>
                {form.kelasIds.length > 0 && !selectedHasAdminJaga ? (
                  <p className="text-[11px] text-muted-foreground">
                    Tidak ada jadwal admin jaga aktif untuk kelas terpilih (umumnya hanya kelas Offline Reguler Sore / Ekstra).
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-medium text-muted-foreground">
                    Pilih Kelas ({form.kelasIds.length} dipilih)
                  </Label>
                  {form.kelasIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, kelasIds: [] }))}
                      className="text-xs text-muted-foreground hover:text-foreground underline"
                    >
                      Reset pilihan
                    </button>
                  ) : null}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={kelasSearch}
                    onChange={(e) => setKelasSearch(e.target.value)}
                    placeholder="Cari nama kelas atau program..."
                    className="h-9 bg-background pl-8 text-sm"
                  />
                </div>

                <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-border/60 bg-background p-2">
                  {filteredKelasOptions.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      Tidak ada kelas yang cocok.
                    </p>
                  ) : (
                    filteredKelasOptions.map((kelas) => {
                      const checked = form.kelasIds.includes(kelas.id);
                      return (
                        <label
                          key={kelas.id}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                            checked ? "bg-primary/10" : "hover:bg-muted/50"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(v) =>
                                toggleKelas(kelas.id, v === true)
                              }
                            />
                            <span className="min-w-0">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-medium text-foreground">
                                  {kelas.namaKelas}
                                </span>
                                <Badge variant="outline" className="shrink-0 text-[10px]">
                                  {kelas.mode}
                                </Badge>
                                <span className="text-[11px] text-muted-foreground">
                                  {kelas.tipe}
                                </span>
                                {!kelas.isAnnounced ? (
                                  <Badge
                                    variant="secondary"
                                    className="shrink-0 bg-amber-500/15 text-[10px] text-amber-700 dark:text-amber-300"
                                  >
                                    Belum diumumkan
                                  </Badge>
                                ) : null}
                              </span>
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>{kelas.jumlahUjian} ujian</span>
                            {kelas.jumlahAdminJaga > 0 ? (
                              <>
                                <span>•</span>
                                <span className="font-medium text-primary">
                                  {kelas.jumlahAdminJaga} jaga
                                </span>
                              </>
                            ) : null}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="announcement-title">Judul</Label>
            <Input
              id="announcement-title"
              value={form.title}
              onChange={(e) => {
                setTitleEditedManually(true);
                setForm((prev) => ({ ...prev, title: e.target.value }));
              }}
              placeholder={
                announcementType === "schedule"
                  ? "Otomatis terisi saat kelas dipilih..."
                  : "Contoh: Penyesuaian jadwal layanan internal"
              }
              autoFocus={announcementType === "general"}
            />
          </div>

          <div className="space-y-2">
            <Label>Isi Pengumuman</Label>
            <HtmlEditor
              value={form.description}
              defaultMode={announcementType === "schedule" ? "preview" : "visual"}
              onChange={(next) => {
                setDescEditedManually(true);
                setForm((prev) => ({ ...prev, description: next }));
              }}
              placeholder="Tulis pengumuman di sini..."
            />
            <p className="text-xs text-muted-foreground">
              {announcementType === "schedule"
                ? "Template kartu memo resmi otomatis terisi (tampil di tab Preview). Klik tab HTML jika ingin menyesuaikan teks memo."
                : "Gunakan toolbar untuk format cepat, atau aktifkan Mode HTML untuk menulis kode HTML langsung."}
            </p>
          </div>

          <div className="space-y-3 rounded-2xl border border-border/60 bg-muted/25 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-foreground">
                {announcementType === "schedule" ? "Lampiran Tambahan (Opsional)" : "Lampiran"}
              </p>
              <span className="text-xs text-muted-foreground">
                {form.attachments.length + selectedFiles.length} file
              </span>
            </div>

            <Input
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp"
              onChange={(event) => {
                handlePickFiles(event.target.files);
                event.currentTarget.value = "";
              }}
            />

            {selectedFiles.length > 0 ? (
              <div className="space-y-2">
                {selectedFiles.map((file, index) => (
                  <div
                    key={`${file.name}-${file.lastModified}-${file.size}`}
                    className="flex items-center justify-between rounded-lg border border-dashed border-border/60 bg-background px-3 py-2 text-sm transition-colors hover:bg-muted/30"
                  >
                    <span className="truncate text-foreground">{file.name}</span>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() =>
                        setSelectedFiles((prev) =>
                          prev.filter((_, itemIndex) => itemIndex !== index),
                        )
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}

            {form.attachments.length > 0 ? (
              <div className="space-y-2">
                {form.attachments.map((item) => (
                  <div
                    key={item.url}
                    className="flex items-center justify-between rounded-lg border border-border/60 bg-background px-3 py-2 text-sm transition-colors hover:bg-muted/30"
                  >
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-w-0 items-center gap-2 text-foreground hover:underline"
                    >
                      <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{item.fileName}</span>
                    </a>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => removeAttachment(item.url)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Paperclip}
                title={
                  announcementType === "schedule"
                    ? "Tidak perlu upload PDF jadwal"
                    : "Belum ada lampiran"
                }
                description={
                  announcementType === "schedule"
                    ? "Jadwal live & tombol unduh PDF otomatis tersedia dari data ARKA. Upload di sini hanya jika ada dokumen tambahan."
                    : "File yang dipilih akan otomatis di-upload saat tombol simpan ditekan."
                }
                className="min-h-24 rounded-xl px-4 py-4"
              />
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="announcement-start">Tanggal Mulai</Label>
              <Input
                id="announcement-start"
                type="date"
                value={form.startDate}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  if (announcementType === "schedule" && !endDateEditedManually) {
                    setForm((prev) => ({
                      ...prev,
                      startDate: nextStart,
                      endDate: addDaysToIsoDate(nextStart, 30),
                      description:
                        !descEditedManually && prev.kelasIds.length > 0
                          ? buildScheduleMemoHtml({
                              title: prev.title,
                              dateIso: nextStart,
                              includePengawas: prev.includePengawas,
                              includeAdminJaga: prev.includeAdminJaga,
                              signature: "ME",
                            })
                          : prev.description,
                    }));
                  } else {
                    setForm((prev) => ({ ...prev, startDate: nextStart }));
                  }
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="announcement-end">
                Tanggal Selesai
                {announcementType === "schedule" ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    (otomatis +30 hari)
                  </span>
                ) : null}
              </Label>
              <Input
                id="announcement-end"
                type="date"
                value={form.endDate}
                onChange={(e) => {
                  setEndDateEditedManually(true);
                  setForm((prev) => ({ ...prev, endDate: e.target.value }));
                }}
              />
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-border/60 bg-muted/25 p-4">
            <p className="text-sm font-medium text-foreground">Target Audiens</p>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox
                checked={form.all}
                onCheckedChange={(value) =>
                  setForm((prev) => ({ ...prev, all: value === true }))
                }
              />
              Semua pengguna internal
            </label>

            <div className="grid gap-2 sm:grid-cols-2">
              {ROLE_OPTIONS.map((role) => (
                <label
                  key={role.id}
                  className={`flex items-center gap-2 text-sm ${
                    form.all ? "text-muted-foreground" : "text-foreground"
                  }`}
                >
                  <Checkbox
                    checked={form.roles.includes(role.id)}
                    disabled={form.all}
                    onCheckedChange={(value) =>
                      toggleRole(role.id, value === true)
                    }
                  />
                  Role: {role.label}
                </label>
              ))}
            </div>

            {divisiOptions.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {divisiOptions.map((d) => (
                  <label
                    key={d.id}
                    className={`flex items-center gap-2 text-sm ${
                      form.all ? "text-muted-foreground" : "text-foreground"
                    }`}
                  >
                    <Checkbox
                      checked={form.divisiIds.includes(d.id)}
                      disabled={form.all}
                      onCheckedChange={(value) =>
                        toggleDivisi(d.id, value === true)
                      }
                    />
                    Divisi: {d.nama}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border/60 bg-muted/25 p-4">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox
              checked={form.isPinned}
              onCheckedChange={(v) =>
                setForm((prev) => ({ ...prev, isPinned: v === true }))
              }
            />
            Sematkan di atas inbox
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox
              checked={form.requiresAck}
              onCheckedChange={(v) =>
                setForm((prev) => ({ ...prev, requiresAck: v === true }))
              }
            />
            Wajib konfirmasi baca
          </label>
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-sm text-muted-foreground">Status:</span>
            <Button
              type="button"
              size="sm"
              variant={form.status === "draft" ? "outline" : "default"}
              className="h-8 rounded-lg px-3"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  status: prev.status === "draft" ? "published" : "draft",
                }))
              }
            >
              {form.status === "draft" ? "Draft" : "Publikasi"}
            </Button>
          </div>
        </div>

        <DialogFooter className="shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit || isPending}>
            {isPending
              ? "Menyimpan..."
              : mode === "edit"
                ? "Simpan Perubahan"
                : form.status === "draft"
                  ? "Simpan Draft"
                  : "Publikasikan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }
      reject(new Error("Gagal membaca file."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}
