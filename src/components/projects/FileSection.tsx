"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import JSZip from "jszip";
import { formatDistanceToNow } from "date-fns";
import { id } from "date-fns/locale";
import {
  Archive,
  Check,
  Copy,
  Download,
  Eye,
  FileUp,
  Loader2,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  deleteProjectFile,
  updateProjectFile,
  uploadProjectFile,
  type ProjectFileRow,
} from "@/server/actions/projects";
import {
  PROJECT_FILE_CATEGORIES,
  PROJECT_FILE_CATEGORY_LABELS,
  type ProjectFileCategory,
} from "@/lib/project-constants";
import { fileSize, fileTypeIcon } from "@/lib/project-display-utils";
import { downloadFileWithName } from "@/lib/storage/client-download";
import { tryDirectHostedUpload } from "@/lib/storage/client-upload";
import { FilePreviewModal } from "./FilePreviewModal";
import { EmptyText } from "./shared-ui";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "zip",
]);

type TypeFilter = "all" | "pdf" | "doc" | "sheet" | "image" | "zip";
type SortBy = "newest" | "name_asc" | "size_desc";

function matchesTypeFilter(file: ProjectFileRow, filter: TypeFilter): boolean {
  if (filter === "all") return true;
  const mime = file.mimeType.toLowerCase();
  const name = file.fileName.toLowerCase();
  if (filter === "pdf") return mime === "application/pdf" || name.endsWith(".pdf");
  if (filter === "image") return mime.startsWith("image/");
  if (filter === "sheet") {
    return mime.includes("spreadsheet") || mime.includes("excel") || name.endsWith(".xlsx") || name.endsWith(".xls");
  }
  if (filter === "doc") {
    return (
      mime.includes("word") ||
      mime.includes("powerpoint") ||
      mime.includes("presentation") ||
      name.endsWith(".doc") ||
      name.endsWith(".docx") ||
      name.endsWith(".ppt") ||
      name.endsWith(".pptx")
    );
  }
  if (filter === "zip") return mime.includes("zip") || name.endsWith(".zip");
  return true;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

export function FileSection({
  projectId,
  files,
  canUpload,
  onRefresh,
  pending,
}: {
  projectId: string;
  files: ProjectFileRow[];
  canUpload: boolean;
  onRefresh: () => void;
  pending: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    percent: number;
    fileName: string;
  } | null>(null);
  const [zipProgress, setZipProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [uploadCategory, setUploadCategory] = useState<ProjectFileCategory>("lainnya");
  const [previewFile, setPreviewFile] = useState<ProjectFileRow | null>(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("newest");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = files.filter((file) => {
      if (q && !file.fileName.toLowerCase().includes(q)) return false;
      if (categoryFilter !== "all" && (file.category || "lainnya") !== categoryFilter) return false;
      if (!matchesTypeFilter(file, typeFilter)) return false;
      return true;
    });

    return [...result].sort((a, b) => {
      if (sortBy === "name_asc") return a.fileName.localeCompare(b.fileName, "id");
      if (sortBy === "size_desc") return b.fileSize - a.fileSize;
      return new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
    });
  }, [files, search, categoryFilter, typeFilter, sortBy]);

  async function uploadFiles(fileList: FileList | File[] | null) {
    if (!fileList) return;
    const candidates = Array.from(fileList);
    if (candidates.length === 0) return;

    const validFiles: File[] = [];
    for (const file of candidates) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        toast.error(`Format "${file.name}" tidak didukung.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        toast.error(`"${file.name}" melebihi batas 20 MB.`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    startTransition(async () => {
      let successCount = 0;
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        if (!file) continue;
        setUploadProgress({
          current: i + 1,
          total: validFiles.length,
          percent: 0,
          fileName: file.name,
        });
        try {
          const direct = await tryDirectHostedUpload({
            file,
            folder: `projects/${projectId}`,
            onProgress: (percent) => {
              setUploadProgress({
                current: i + 1,
                total: validFiles.length,
                percent,
                fileName: file.name,
              });
            },
          });
          const result = direct
            ? await uploadProjectFile(projectId, {
                fileName: direct.fileName,
                contentType: direct.contentType,
                preUploaded: {
                  key: direct.key,
                  url: direct.url,
                  size: direct.size,
                },
                category: uploadCategory,
              })
            : await uploadProjectFile(projectId, {
                fileName: file.name,
                contentType: file.type || "application/octet-stream",
                dataUrl: await readFileAsDataUrl(file),
                category: uploadCategory,
              });
          if (result.ok) {
            successCount++;
          } else {
            toast.error(`${file.name}: ${result.error}`);
          }
        } catch (err) {
          toast.error(
            err instanceof Error ? `${file.name}: ${err.message}` : `Gagal membaca "${file.name}".`,
          );
        }
      }

      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (successCount > 0) {
        toast.success(
          successCount === 1
            ? "File berhasil diunggah."
            : `${successCount} file berhasil diunggah.`,
        );
        onRefresh();
      }
    });
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files?.length) {
      void uploadFiles(event.dataTransfer.files);
    }
  }

  function handleDragOver(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(true);
  }

  function handleDragLeave(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
  }

  function startRename(file: ProjectFileRow) {
    setEditingId(file.id);
    setEditingName(file.fileName);
  }

  function saveRename(file: ProjectFileRow) {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === file.fileName) {
      setEditingId(null);
      return;
    }
    startTransition(async () => {
      const result = await updateProjectFile(file.id, { fileName: trimmed });
      if (result.ok) {
        toast.success("Nama file diperbarui.");
        setEditingId(null);
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function changeCategory(file: ProjectFileRow, category: ProjectFileCategory) {
    if (file.category === category) return;
    startTransition(async () => {
      const result = await updateProjectFile(file.id, { category });
      if (result.ok) {
        toast.success("Kategori file diperbarui.");
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  async function handleDownload(file: ProjectFileRow) {
    if (downloadingId === file.id) return;
    setDownloadingId(file.id);
    try {
      await downloadFileWithName(file.fileUrl, file.fileName);
    } finally {
      setDownloadingId((curr) => (curr === file.id ? null : curr));
    }
  }

  function copyLink(file: ProjectFileRow) {
    const absoluteUrl = new URL(file.fileUrl, window.location.origin).toString();
    navigator.clipboard.writeText(absoluteUrl).then(
      () => toast.success("Tautan file disalin."),
      () => toast.error("Gagal menyalin tautan."),
    );
  }

  async function downloadAllAsZip() {
    const targets = filteredFiles.length > 0 ? filteredFiles : files;
    if (targets.length === 0 || zipProgress) return;

    setZipProgress({ current: 0, total: targets.length });
    const zip = new JSZip();
    const usedPaths = new Set<string>();
    let addedCount = 0;
    let failedCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        const file = targets[i];
        if (!file) continue;
        setZipProgress({ current: i + 1, total: targets.length });

        try {
          const res = await fetch(file.fileUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buffer = await res.arrayBuffer();

          const catKey = (file.category || "lainnya") as ProjectFileCategory;
          const folderName = (PROJECT_FILE_CATEGORY_LABELS[catKey] ?? "Lainnya")
            .replace(/[\\/:*?"<>|]+/g, "-")
            .trim();
          const baseFileName = file.fileName.replace(/[\\/:*?"<>|]+/g, "-").trim() || "file";

          let zipPath = `${folderName}/${baseFileName}`;
          if (usedPaths.has(zipPath.toLowerCase())) {
            const dotIdx = baseFileName.lastIndexOf(".");
            const stem = dotIdx > 0 ? baseFileName.slice(0, dotIdx) : baseFileName;
            const ext = dotIdx > 0 ? baseFileName.slice(dotIdx) : "";
            let counter = 2;
            while (usedPaths.has(`${folderName}/${stem} (${counter})${ext}`.toLowerCase())) {
              counter++;
            }
            zipPath = `${folderName}/${stem} (${counter})${ext}`;
          }
          usedPaths.add(zipPath.toLowerCase());
          zip.file(zipPath, buffer);
          addedCount++;
        } catch {
          failedCount++;
        }
      }

      if (addedCount === 0) {
        toast.error("Gagal mengunduh file untuk dikemas ke ZIP.");
        return;
      }

      const blob = await zip.generateAsync({ type: "blob" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = blobUrl;
      link.download = `project-files-${projectId.slice(0, 8)}-${dateStr}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      if (failedCount > 0) {
        toast.warning(`${addedCount} file dikemas ke ZIP (${failedCount} file gagal diambil).`);
      } else {
        toast.success(`${addedCount} file berhasil diunduh sebagai ZIP.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal membuat file ZIP.");
    } finally {
      setZipProgress(null);
    }
  }

  function remove(file: ProjectFileRow) {
    if (!window.confirm(`Hapus file "${file.fileName}"?`)) return;
    startTransition(async () => {
      const result = await deleteProjectFile(file.id);
      if (result.ok) {
        toast.success("File berhasil dihapus.");
        if (previewFile?.id === file.id) setPreviewFile(null);
        onRefresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  const busy = isPending || pending;

  return (
    <section className="space-y-4 rounded-xl border border-border/60 bg-card p-5 shadow-sm">
      {canUpload ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Kategori saat unggah:</span>
            <div className="flex flex-wrap gap-1.5">
              {PROJECT_FILE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setUploadCategory(cat)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                    uploadCategory === cat
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border/60 bg-background text-muted-foreground hover:bg-accent"
                  }`}
                >
                  {PROJECT_FILE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`relative rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              dragOver
                ? "border-primary bg-primary/5"
                : "border-border/60 hover:border-muted-foreground/30"
            }`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            <Label className="flex cursor-pointer flex-col items-center gap-2 text-sm">
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              ) : (
                <FileUp className="h-5 w-5 text-muted-foreground" />
              )}
              <span className="font-medium text-foreground">
                {uploadProgress
                  ? `Mengunggah ${uploadProgress.current}/${uploadProgress.total}: ${uploadProgress.fileName} (${uploadProgress.percent}%)`
                  : dragOver
                    ? "Lepaskan file di sini"
                    : "Klik atau seret file ke sini untuk upload"}
              </span>
              {uploadProgress ? (
                <div className="mx-auto w-full max-w-xs space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-150"
                      style={{ width: `${uploadProgress.percent}%` }}
                    />
                  </div>
                </div>
              ) : null}
              <span className="text-xs text-muted-foreground">
                PDF, Excel, Word, PowerPoint, Gambar, ZIP — max 20 MB (bisa banyak file sekaligus)
              </span>
              <Input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(event) => void uploadFiles(event.target.files)}
              />
            </Label>
          </div>
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama file..."
              className="h-8 pl-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Filter kategori"
            >
              <option value="all">Semua Kategori</option>
              {PROJECT_FILE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {PROJECT_FILE_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Filter tipe file"
            >
              <option value="all">Semua Tipe</option>
              <option value="pdf">PDF</option>
              <option value="doc">Word / PPT</option>
              <option value="sheet">Excel</option>
              <option value="image">Gambar</option>
              <option value="zip">ZIP</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              aria-label="Urutkan file"
            >
              <option value="newest">Terbaru</option>
              <option value="name_asc">Nama A–Z</option>
              <option value="size_desc">Ukuran Terbesar</option>
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={Boolean(zipProgress) || filteredFiles.length === 0}
              onClick={() => void downloadAllAsZip()}
              title="Kemas seluruh file yang tampil menjadi satu arsip ZIP"
            >
              {zipProgress ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    ZIP {zipProgress.current}/{zipProgress.total}...
                  </span>
                </>
              ) : (
                <>
                  <Archive className="h-3.5 w-3.5" />
                  <span>Unduh Semua (.zip)</span>
                </>
              )}
            </Button>
          </div>
        </div>
      ) : null}

      <FilePreviewModal
        file={previewFile}
        files={filteredFiles}
        onSelectFile={setPreviewFile}
        onClose={() => setPreviewFile(null)}
      />

      <div className="space-y-2">
        {filteredFiles.map((file) => {
          const Icon = fileTypeIcon(file.mimeType);
          const isImage = file.mimeType.startsWith("image/");
          const categoryKey = (file.category || "lainnya") as ProjectFileCategory;
          const categoryLabel = PROJECT_FILE_CATEGORY_LABELS[categoryKey] ?? "Lainnya";
          const isEditing = editingId === file.id;

          return (
            <div
              key={file.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border/60 p-3 transition-colors hover:bg-accent/30 sm:flex-nowrap"
            >
              {isImage ? (
                <button
                  type="button"
                  className="shrink-0 cursor-pointer"
                  onClick={() => setPreviewFile(file)}
                  title="Pratinjau file"
                >
                  <img
                    src={file.fileUrl}
                    alt={file.fileName}
                    className="h-10 w-10 rounded-md border border-border/60 object-cover"
                  />
                </button>
              ) : (
                <button
                  type="button"
                  className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border/60 bg-muted/50 transition-colors hover:bg-muted"
                  onClick={() => setPreviewFile(file)}
                  title="Pratinjau file"
                >
                  <Icon className="h-5 w-5 text-muted-foreground" />
                </button>
              )}

              <div className="min-w-0 flex-1">
                {isEditing ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveRename(file);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      className="h-7 text-sm"
                      autoFocus
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => saveRename(file)}
                      title="Simpan"
                    >
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setEditingId(null)}
                      title="Batal"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewFile(file)}
                      className="truncate text-left text-sm font-medium hover:text-primary hover:underline"
                    >
                      {file.fileName}
                    </button>
                    {canUpload ? (
                      <select
                        value={categoryKey}
                        onChange={(e) => changeCategory(file, e.target.value as ProjectFileCategory)}
                        className="rounded-full border border-border/60 bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                        aria-label="Ubah kategori file"
                      >
                        {PROJECT_FILE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {PROJECT_FILE_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Badge variant="secondary" className="text-[11px] font-normal">
                        {categoryLabel}
                      </Badge>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {fileSize(file.fileSize)} &middot; {file.uploaderName ?? "User"} &middot;{" "}
                  {formatDistanceToNow(new Date(file.uploadedAt), { addSuffix: true, locale: id })}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setPreviewFile(file)}
                  title="Pratinjau tanpa download"
                >
                  <Eye className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => copyLink(file)}
                  title="Salin tautan"
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  title="Unduh file"
                  disabled={downloadingId === file.id}
                  onClick={() => void handleDownload(file)}
                >
                  {downloadingId === file.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                </Button>
                {canUpload ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => startRename(file)}
                      title="Ubah nama file"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => remove(file)}
                      title="Hapus file"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}

        {files.length === 0 ? (
          <EmptyText
            icon={FileUp}
            title="Belum ada file"
            text="Dokumen project, bukti pembayaran, materi, dan lampiran pendukung akan tampil di sini."
          />
        ) : filteredFiles.length === 0 ? (
          <EmptyText
            icon={Search}
            title="Tidak ada file yang cocok"
            text="Coba ubah kata kunci pencarian atau filter kategori/tipe file."
          />
        ) : null}
      </div>
    </section>
  );
}
