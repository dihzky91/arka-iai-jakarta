"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  Home,
  Info,
  Loader2,
  MoreVertical,
  Pencil,
  Search,
  Shield,
  Star,
  Trash2,
  Upload,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ManageAccessModal } from "@/components/dokumen/ManageAccessModal";
import { tryDirectHostedUpload } from "@/lib/storage/client-upload";
import { optimizeRepositoryImage } from "@/lib/storage/repository-image-optimization";
import { REPOSITORY_MAX_FILE_MB, REPOSITORY_UPLOAD_TIMEOUT_MS, repositorySizeError } from "@/lib/dokumen-upload-policy";
import { cn } from "@/lib/utils";
import {
  createDokumenFolder,
  deleteDokumenItem,
  getDokumenDirectory,
  getFolderDetailsAndAccess,
  renameDokumenItem,
  toggleDokumenFavorite,
  type AccessRuleDTO,
  type DirectoryPayload,
  type FileItemDTO,
  type FolderItemDTO,
} from "@/server/actions/dokumen";
import {
  canManageFolderAccess,
  canOrganizeFolder,
  canReadFolder,
  canUploadToFolder,
  type DokumenPermission,
} from "@/lib/dokumen-permissions";

interface PickerOptions {
  divisi: Array<{ id: string; label: string }>;
  users: Array<{ id: string; label: string; email: string }>;
}

interface DokumenRepositoryClientProps {
  initialData: DirectoryPayload;
  pickerOptions: PickerOptions;
}

type SelectedItem =
  | { type: "folder"; data: FolderItemDTO }
  | { type: "file"; data: FileItemDTO }
  | null;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return FileImage;
  if (mimeType.includes("spreadsheet") || mimeType.includes("excel") || mimeType.includes("csv")) {
    return FileSpreadsheet;
  }
  if (mimeType.includes("pdf") || mimeType.includes("word") || mimeType.includes("text")) {
    return FileText;
  }
  return FileIcon;
}

export function DokumenRepositoryClient({
  initialData,
  pickerOptions,
}: DokumenRepositoryClientProps) {
  const [data, setData] = useState<DirectoryPayload>(initialData);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [mode, setMode] = useState<"browse" | "favorites" | "shared">("browse");
  const [limit, setLimit] = useState(100);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [compressImages, setCompressImages] = useState(true);
  const [uploadStatus, setUploadStatus] = useState<{ name: string; index: number; total: number; percent: number | null; phase: string } | null>(null);
  const uploadLock = useRef(false);
  const [dragOver, setDragOver] = useState(false);

  const [selected, setSelected] = useState<SelectedItem>(null);
  const [selectedFolderAccess, setSelectedFolderAccess] = useState<{
    permission: DokumenPermission;
    rules: AccessRuleDTO[];
  } | null>(null);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [renameTarget, setRenameTarget] = useState<{
    itemType: "folder" | "file";
    itemId: string;
    name: string;
  } | null>(null);

  const [accessModalTarget, setAccessModalTarget] = useState<{
    folderId: string;
    folderName: string;
    isPublicRead: boolean;
    rules: AccessRuleDTO[];
  } | null>(null);

  const [previewFile, setPreviewFile] = useState<FileItemDTO | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDirectory = useCallback(
    async (opts?: {
      nextFolderId?: string | null;
      nextMode?: "browse" | "favorites" | "shared";
      nextSearch?: string;
      nextLimit?: number;
    }) => {
      const targetFolder =
        opts && "nextFolderId" in opts ? opts.nextFolderId : folderId;
      const targetMode = opts?.nextMode ?? mode;
      const targetSearch = opts?.nextSearch ?? search;

      setLoading(true);
      try {
        const res = await getDokumenDirectory({
          folderId: targetFolder,
          mode: targetMode,
          search: targetSearch,
          limit: opts?.nextLimit ?? limit,
        });
        setData(res);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Gagal memuat dokumen.");
      } finally {
        setLoading(false);
      }
    },
    [folderId, mode, search, limit],
  );

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setLimit(100);
      void loadDirectory({ nextSearch: search, nextLimit: 100 });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Muat detail akses saat memilih folder
  useEffect(() => {
    if (selected?.type === "folder") {
      getFolderDetailsAndAccess(selected.data.id)
        .then((res) =>
          setSelectedFolderAccess({
            permission: res.permission,
            rules: res.accessRules,
          }),
        )
        .catch(() => setSelectedFolderAccess(null));
    } else if (!selected && data.currentFolder) {
      setSelectedFolderAccess({
        permission: data.currentFolder.permission,
        rules: data.currentFolder.accessRules,
      });
    } else {
      setSelectedFolderAccess(null);
    }
  }, [selected, data.currentFolder]);

  const openFolder = (id: string | null) => {
    setMode("browse");
    setSearch("");
    setFolderId(id);
    setSelected(null);
    setLimit(100);
    void loadDirectory({ nextFolderId: id, nextMode: "browse", nextSearch: "", nextLimit: 100 });
  };

  const switchMode = (nextMode: "browse" | "favorites" | "shared") => {
    setMode(nextMode);
    setSearch("");
    setFolderId(null);
    setSelected(null);
    setLimit(100);
    void loadDirectory({ nextFolderId: null, nextMode, nextSearch: "", nextLimit: 100 });
  };

  const canCreateHere = data.currentFolder
    ? canOrganizeFolder(data.currentFolder.permission) || data.manageAll
    : data.canCreateRoot;

  const canUploadHere =
    mode === "browse" &&
    !search &&
    (data.currentFolder
      ? canUploadToFolder(data.currentFolder.permission) || data.manageAll
      : data.canCreateRoot);

  const uploadFile = async (file: File) => {
    const uploaded = await tryDirectHostedUpload({
      file,
      folder: "dokumen-repo",
      presignEndpoint: "/api/dokumen/upload",
      extraBody: { folderId },
      timeoutMs: REPOSITORY_UPLOAD_TIMEOUT_MS,
      onProgress: (percent) => setUploadStatus((current) => current ? { ...current, phase: "Mengunggah", percent } : current),
    });

    let init: RequestInit;
    if (uploaded) {
      if (!uploaded.token || uploaded.size !== file.size) throw new Error("Ukuran file di storage tidak sesuai atau tiket tidak valid.");
      setUploadStatus((current) => current ? { ...current, phase: "Menyimpan metadata", percent: 100 } : current);
      init = {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: uploaded.token }),
      };
    } else {
      setUploadStatus((current) => current ? { ...current, phase: "Mengunggah lewat server", percent: null } : current);
      const fd = new FormData();
      fd.append("file", file);
      if (folderId) fd.append("folderId", folderId);
      init = { body: fd };
    }

    const res = await fetch("/api/dokumen/upload", { method: "POST", ...init });
    // Penolakan dari platform (mis. body terlalu besar) tidak berbentuk JSON.
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(
        json.error ??
          (res.status === 413 ? "File terlalu besar untuk server." : `Gagal upload (HTTP ${res.status}).`),
      );
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      await createDokumenFolder({
        name: newFolderName.trim(),
        parentId: folderId,
      });
      toast.success("Folder berhasil dibuat.");
      setNewFolderName("");
      setNewFolderOpen(false);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal membuat folder.");
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || uploadLock.current || !canUploadHere) return;

    uploadLock.current = true;
    setUploading(true);
    let successCount = 0;
    try {
      for (const [index, file] of files.entries()) {
        try {
          const sizeError = repositorySizeError(file.size);
          if (sizeError) throw new Error(sizeError);
          setUploadStatus({ name: file.name, index: index + 1, total: files.length, percent: null, phase: "Menyiapkan file" });
          const prepared = compressImages ? await optimizeRepositoryImage(file) : file;
          setUploadStatus((current) => current ? { ...current, phase: "Memvalidasi upload" } : current);
          await uploadFile(prepared);
          if (prepared.size < file.size) toast.info(`Gambar dioptimalkan: ${formatBytes(file.size)} → ${formatBytes(prepared.size)}.`);
          successCount += 1;
        } catch (err) {
          toast.error(`${file.name}: ${err instanceof Error ? err.message : "Gagal upload"}`);
        }
      }
      if (successCount > 0) {
        toast.success(`${successCount} file berhasil diunggah.`);
        await loadDirectory();
      }
    } finally {
      uploadLock.current = false;
      setUploading(false);
      setUploadStatus(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRename = async () => {
    if (!renameTarget || !renameTarget.name.trim()) return;
    try {
      await renameDokumenItem({
        itemType: renameTarget.itemType,
        itemId: renameTarget.itemId,
        name: renameTarget.name,
      });
      toast.success("Nama berhasil diubah.");
      setRenameTarget(null);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah nama.");
    }
  };

  const handleDelete = async (itemType: "folder" | "file", itemId: string, label: string) => {
    if (!confirm(`Hapus ${itemType === "folder" ? "folder" : "file"} "${label}"?`)) {
      return;
    }
    try {
      await deleteDokumenItem({ itemType, itemId });
      toast.success("Berhasil dihapus.");
      if (selected?.data.id === itemId) setSelected(null);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus.");
    }
  };

  const handleToggleFavorite = async (itemType: "folder" | "file", itemId: string) => {
    try {
      const res = await toggleDokumenFavorite({ itemType, itemId });
      toast.success(res.isFavorite ? "Ditambahkan ke Favorites." : "Dihapus dari Favorites.");
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memperbarui favorit.");
    }
  };

  const openManageAccessForFolder = async (folder: {
    id: string;
    name: string;
    isPublicRead: boolean;
  }) => {
    try {
      const details = await getFolderDetailsAndAccess(folder.id);
      setAccessModalTarget({
        folderId: folder.id,
        folderName: folder.name,
        isPublicRead: folder.isPublicRead,
        rules: details.accessRules,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat akses folder.");
    }
  };

  const detailsContent = (
    <div className="space-y-5">
      {selected ? (
        selected.type === "folder" ? (
          <>
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-100 p-2.5 text-amber-600 dark:bg-amber-950/60">
                <Folder className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold break-words">{selected.data.name}</p>
                <p className="text-xs text-muted-foreground">
                  {selected.data.subfolderCount > 0
                    ? `${selected.data.subfolderCount} Folders, `
                    : ""}
                  {selected.data.fileCount} Files
                </p>
              </div>
            </div>

            <div className="space-y-2 border-t pt-4">
              <p className="text-sm font-medium">Siapa yang punya akses</p>
              {selected.data.isPublicRead && (
                <Badge variant="outline" className="text-xs">
                  Semua Pegawai (Read only)
                </Badge>
              )}
              <div className="space-y-1.5 text-sm">
                {selectedFolderAccess?.rules.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate text-muted-foreground">
                      {r.targetType === "divisi" ? (
                        <Building2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <User className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">{r.targetLabel}</span>
                    </span>
                    <Badge variant="secondary" className="text-[11px] shrink-0">
                      {r.permission.replace("_", " ")}
                    </Badge>
                  </div>
                ))}
                {!selected.data.isPublicRead &&
                  (!selectedFolderAccess || selectedFolderAccess.rules.length === 0) && (
                    <p className="text-xs text-muted-foreground">
                      Hanya pembuat folder & Admin.
                    </p>
                  )}
              </div>

              {(canManageFolderAccess(selected.data.permission) || data.manageAll) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={() => openManageAccessForFolder(selected.data)}
                >
                  <Shield className="mr-2 h-4 w-4" />
                  Manage access
                </Button>
              )}
            </div>

            <div className="space-y-2 border-t pt-4 text-xs">
              <p className="text-sm font-medium">Detail Folder</p>
              <div>
                <p className="text-muted-foreground">Dibuat oleh</p>
                <p className="font-medium">{selected.data.createdByName}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Tanggal dibuat</p>
                <p className="font-medium">
                  {new Date(selected.data.createdAt).toLocaleString("id-ID")}
                </p>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                <FileText className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold break-words">{selected.data.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatBytes(selected.data.sizeBytes)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t pt-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPreviewFile(selected.data)}
              >
                <Eye className="mr-1.5 h-4 w-4" />
                Preview
              </Button>
              <Button type="button" size="sm" asChild>
                <a href={`${selected.data.fileUrl}?download=1`} download={selected.data.name} target="_blank" rel="noreferrer">
                  <Download className="mr-1.5 h-4 w-4" />
                  Download
                </a>
              </Button>
            </div>

            <div className="space-y-2 border-t pt-4 text-xs">
              <p className="text-sm font-medium">Detail File</p>
              <div>
                <p className="text-muted-foreground">Diunggah oleh</p>
                <p className="font-medium">{selected.data.uploadedByName}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Tanggal upload</p>
                <p className="font-medium">
                  {new Date(selected.data.createdAt).toLocaleString("id-ID")}
                </p>
              </div>
            </div>
          </>
        )
      ) : data.currentFolder ? (
        <div className="space-y-3 text-sm">
          <p className="font-semibold">{data.currentFolder.name}</p>
          <p className="text-xs text-muted-foreground">
            Dibuat oleh {data.currentFolder.createdByName}
          </p>
          {(canManageFolderAccess(data.currentFolder.permission) || data.manageAll) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => openManageAccessForFolder(data.currentFolder!)}
            >
              <Shield className="mr-2 h-4 w-4" />
              Manage access
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
          <FileText className="mb-2 h-10 w-10 opacity-30" />
          <p className="text-xs">Pilih folder atau file untuk melihat detailnya.</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Mobile top filter bar */}
      <div className="flex flex-col gap-2 lg:hidden">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari folder atau file..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === "browse" ? "default" : "outline"}
            onClick={() => switchMode("browse")}
            className="min-h-10 flex-1"
          >
            <Home className="mr-1.5 h-4 w-4" />
            Home
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "favorites" ? "default" : "outline"}
            onClick={() => switchMode("favorites")}
            className="min-h-10 flex-1"
          >
            <Star className="mr-1.5 h-4 w-4" />
            Favorites
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "shared" ? "default" : "outline"}
            onClick={() => switchMode("shared")}
            className="min-h-10 flex-1"
          >
            <Users className="mr-1.5 h-4 w-4" />
            Dibagikan
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="space-y-3 rounded-xl border bg-card p-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search folder or file"
                className="pl-8 text-sm"
              />
            </div>
            <nav className="space-y-1">
              <button
                type="button"
                onClick={() => switchMode("browse")}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  mode === "browse"
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted text-muted-foreground",
                )}
              >
                <Home className="h-4 w-4" />
                Home
              </button>
              <button
                type="button"
                onClick={() => switchMode("favorites")}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  mode === "favorites"
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted text-muted-foreground",
                )}
              >
                <Star className="h-4 w-4" />
                Favorites
              </button>
              <button
                type="button"
                onClick={() => switchMode("shared")}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  mode === "shared"
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted text-muted-foreground",
                )}
              >
                <Users className="h-4 w-4" />
                Dibagikan ke saya
              </button>
            </nav>
          </div>
        </aside>

        {/* Center Main Content */}
        <section
          className={cn(
            "lg:col-span-6 rounded-xl border bg-card p-4 transition-colors",
            dragOver && "border-primary bg-primary/5",
          )}
          onDragOver={(e) => {
            if (!canUploadHere) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!canUploadHere) {
              toast.error("Anda tidak memiliki izin upload di lokasi ini.");
              return;
            }
            if (e.dataTransfer.files.length > 0) {
              void handleUploadFiles(e.dataTransfer.files);
            }
          }}
        >
          {/* Breadcrumb & Actions */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex items-center gap-1 overflow-x-auto text-sm">
              <button
                type="button"
                onClick={() => openFolder(null)}
                className="flex items-center gap-1 rounded px-1.5 py-1 font-medium hover:bg-muted shrink-0"
              >
                <Home className="h-4 w-4" />
                <span>{mode === "favorites" ? "Favorites" : mode === "shared" ? "Dibagikan ke saya" : "Home"}</span>
              </button>
              {mode === "browse" &&
                data.breadcrumbs.map((b) => (
                  <div key={b.id} className="flex items-center gap-1 shrink-0">
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    <button
                      type="button"
                      onClick={() => openFolder(b.id)}
                      disabled={!b.canOpen}
                      className="rounded px-1.5 py-1 font-medium hover:bg-muted disabled:text-muted-foreground disabled:hover:bg-transparent"
                    >
                      {b.name}
                    </button>
                  </div>
                ))}
            </div>

            <div className="flex items-center gap-2">
              {canCreateHere && mode === "browse" && !search && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setNewFolderOpen(true)}
                  className="min-h-9"
                >
                  <FolderPlus className="mr-1.5 h-4 w-4" />
                  New folder
                </Button>
              )}
              {canUploadHere && mode === "browse" && !search && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) void handleUploadFiles(e.target.files);
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="min-h-9"
                  >
                    {uploading ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="mr-1.5 h-4 w-4" />
                    )}
                    Add files
                  </Button>
                </>
              )}
            </div>
          </div>

          {canUploadHere && (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Maks. {REPOSITORY_MAX_FILE_MB} MB per file</span>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={compressImages} disabled={uploading} onChange={(event) => setCompressImages(event.target.checked)} />
                Optimalkan JPG/PNG (metadata gambar dapat berubah)
              </label>
              <span>Nonaktifkan untuk menyimpan gambar asli.</span>
            </div>
          )}
          {uploadStatus && (
            <div className="mb-3 rounded-md border p-3 text-sm" role="status" aria-live="polite">
              <p className="truncate font-medium">{uploadStatus.index}/{uploadStatus.total} · {uploadStatus.name}</p>
              <p className="text-xs text-muted-foreground">{uploadStatus.phase}{uploadStatus.percent !== null ? ` · ${uploadStatus.percent}%` : ""}</p>
              <progress className="mt-2 h-2 w-full" max={100} value={uploadStatus.percent ?? undefined} aria-label="Progres upload file" />
            </div>
          )}

          {/* Listing */}
          {loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Memuat isi folder...
            </div>
          ) : data.folders.length === 0 && data.files.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
              <Folder className="mb-2 h-10 w-10 opacity-30" />
              <p className="text-sm font-medium">
                {data.currentFolder && !canReadFolder(data.currentFolder.permission)
                  ? "Anda hanya dapat mengunggah ke folder ini"
                  : "Belum ada dokumen atau folder"}
              </p>
              {canUploadHere && (
                <p className="mt-1 text-xs">
                  Klik &quot;Add files&quot; atau seret file ke area ini untuk mengunggah.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {data.folders.map((folder) => {
                const isSelected =
                  selected?.type === "folder" && selected.data.id === folder.id;
                const canOrg = canOrganizeFolder(folder.permission) || data.manageAll;
                return (
                  <div
                    key={folder.id}
                    onClick={() => setSelected({ type: "folder", data: folder })}
                    onDoubleClick={() => openFolder(folder.id)}
                    className={cn(
                      "group flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors",
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-transparent hover:bg-muted/60",
                    )}
                  >
                    <div
                      className="flex min-w-0 flex-1 items-center gap-3"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected({ type: "folder", data: folder });
                      }}
                    >
                      <Folder className="h-5 w-5 shrink-0 text-amber-500" />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openFolder(folder.id);
                          }}
                          className="block truncate text-left text-sm font-medium hover:underline"
                        >
                          {folder.name}
                        </button>
                        <p className="text-xs text-muted-foreground">
                          {folder.subfolderCount > 0
                            ? `${folder.subfolderCount} Folders, `
                            : ""}
                          {folder.fileCount} Files
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleFavorite("folder", folder.id);
                        }}
                        aria-label="Favoritkan"
                      >
                        <Star
                          className={cn(
                            "h-4 w-4",
                            folder.isFavorite
                              ? "fill-amber-400 text-amber-400"
                              : "text-muted-foreground",
                          )}
                        />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 lg:hidden"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected({ type: "folder", data: folder });
                          setMobileDetailsOpen(true);
                        }}
                        aria-label="Detail folder"
                      >
                        <Info className="h-4 w-4 text-muted-foreground" />
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openFolder(folder.id)}>
                            Buka Folder
                          </DropdownMenuItem>
                          {(canManageFolderAccess(folder.permission) || data.manageAll) && (
                            <DropdownMenuItem
                              onClick={() => openManageAccessForFolder(folder)}
                            >
                              <Shield className="mr-2 h-4 w-4" />
                              Manage access
                            </DropdownMenuItem>
                          )}
                          {canOrg && (
                            <>
                              <DropdownMenuItem
                                onClick={() =>
                                  setRenameTarget({
                                    itemType: "folder",
                                    itemId: folder.id,
                                    name: folder.name,
                                  })
                                }
                              >
                                <Pencil className="mr-2 h-4 w-4" />
                                Ubah Nama
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() =>
                                  handleDelete("folder", folder.id, folder.name)
                                }
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Hapus
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}

              {data.files.map((file) => {
                const Icon = getFileIcon(file.mimeType);
                const isSelected =
                  selected?.type === "file" && selected.data.id === file.id;
                const canOrg = canOrganizeFolder(file.permission) || data.manageAll;

                return (
                  <div
                    key={file.id}
                    onClick={() => setSelected({ type: "file", data: file })}
                    className={cn(
                      "group flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors",
                      isSelected
                        ? "border-primary bg-primary/5"
                        : "border-transparent hover:bg-muted/60",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Icon className="h-5 w-5 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{file.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatBytes(file.sizeBytes)} • {file.uploadedByName}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleFavorite("file", file.id);
                        }}
                        aria-label="Favoritkan"
                      >
                        <Star
                          className={cn(
                            "h-4 w-4",
                            file.isFavorite
                              ? "fill-amber-400 text-amber-400"
                              : "text-muted-foreground",
                          )}
                        />
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 lg:hidden"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected({ type: "file", data: file });
                          setMobileDetailsOpen(true);
                        }}
                        aria-label="Detail file"
                      >
                        <Info className="h-4 w-4 text-muted-foreground" />
                      </Button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setPreviewFile(file)}>
                            <Eye className="mr-2 h-4 w-4" />
                            Preview
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <a href={`${file.fileUrl}?download=1`} download={file.name} target="_blank" rel="noreferrer">
                              <Download className="mr-2 h-4 w-4" />
                              Download
                            </a>
                          </DropdownMenuItem>
                          {canOrg && (
                            <>
                              <DropdownMenuItem
                                onClick={() =>
                                  setRenameTarget({
                                    itemType: "file",
                                    itemId: file.id,
                                    name: file.name,
                                  })
                                }
                              >
                                <Pencil className="mr-2 h-4 w-4" />
                                Ubah Nama
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => handleDelete("file", file.id, file.name)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Hapus
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}

              {data.hasMore && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setLimit(limit + 100);
                    void loadDirectory({ nextLimit: limit + 100 });
                  }}
                >
                  Muat lebih banyak
                </Button>
              )}
            </div>
          )}
        </section>

        {/* Desktop Right Details Panel */}
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="rounded-xl border bg-card p-4">
            <h3 className="mb-4 text-sm font-semibold">Details</h3>
            {detailsContent}
          </div>
        </aside>
      </div>

      {/* Mobile Details Dialog */}
      <Dialog open={mobileDetailsOpen} onOpenChange={setMobileDetailsOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Details</DialogTitle>
          </DialogHeader>
          {detailsContent}
        </DialogContent>
      </Dialog>

      {/* New Folder Dialog */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Buat Folder Baru</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="folder-name">Nama Folder</Label>
            <Input
              id="folder-name"
              placeholder="Contoh: File Legalitas IAI"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateFolder();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewFolderOpen(false)}>
              Batal
            </Button>
            <Button onClick={handleCreateFolder} disabled={creatingFolder}>
              {creatingFolder && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Buat Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && setRenameTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah Nama</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="rename-input">Nama Baru</Label>
            <Input
              id="rename-input"
              value={renameTarget?.name ?? ""}
              onChange={(e) =>
                setRenameTarget((prev) =>
                  prev ? { ...prev, name: e.target.value } : null,
                )
              }
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              Batal
            </Button>
            <Button onClick={handleRename}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Access Modal */}
      {accessModalTarget && (
        <ManageAccessModal
          open={Boolean(accessModalTarget)}
          onOpenChange={(open) => !open && setAccessModalTarget(null)}
          folderId={accessModalTarget.folderId}
          folderName={accessModalTarget.folderName}
          initialPublicRead={accessModalTarget.isPublicRead}
          initialRules={accessModalTarget.rules}
          pickerOptions={pickerOptions}
          onSaved={() => void loadDirectory()}
        />
      )}

      {/* Preview File Modal */}
      <Dialog
        open={Boolean(previewFile)}
        onOpenChange={(open) => !open && setPreviewFile(null)}
      >
        <DialogContent className="max-h-[90vh] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 pr-6">
              <span className="truncate">{previewFile?.name}</span>
              {previewFile && (
                <Button size="sm" variant="outline" asChild>
                  <a href={previewFile.fileUrl} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-1.5 h-4 w-4" />
                    Buka Tab Baru
                  </a>
                </Button>
              )}
            </DialogTitle>
          </DialogHeader>
          {previewFile && (
            <div className="mt-2 max-h-[70vh] overflow-auto rounded-lg border bg-muted/20 p-2">
              {previewFile.mimeType.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewFile.fileUrl}
                  alt={previewFile.name}
                  className="mx-auto max-h-[65vh] object-contain"
                />
              ) : previewFile.mimeType === "application/pdf" ? (
                <iframe
                  src={previewFile.fileUrl}
                  title={previewFile.name}
                  className="h-[65vh] w-full rounded"
                />
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <FileText className="mb-2 h-10 w-10 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    Preview langsung tidak tersedia untuk tipe file ini.
                  </p>
                  <Button className="mt-3" asChild>
                    <a href={`${previewFile.fileUrl}?download=1`} download={previewFile.name} target="_blank" rel="noreferrer">
                      <Download className="mr-2 h-4 w-4" />
                      Download File
                    </a>
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
