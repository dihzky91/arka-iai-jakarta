"use client";

import { useEffect, useState } from "react";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileWarning,
  Loader2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ProjectFileRow } from "@/server/actions/projects";
import { fileSize, fileTypeIcon } from "@/lib/project-display-utils";
import { downloadFileWithName } from "@/lib/storage/client-download";
import { buildFileAccessUrl, canUseOfficeOnlineViewer } from "@/lib/storage/file-url";

type FileKind = "image" | "pdf" | "excel" | "docx" | "office" | "zip" | "other";

function detectFileKind(file: ProjectFileRow): FileKind {
  const mime = file.mimeType.toLowerCase();
  const name = file.fileName.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    name.endsWith(".xlsx") ||
    name.endsWith(".xls") ||
    name.endsWith(".csv")
  ) {
    return "excel";
  }
  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx")
  ) {
    return "docx";
  }
  if (
    mime.includes("msword") ||
    mime.includes("powerpoint") ||
    mime.includes("presentation") ||
    name.endsWith(".doc") ||
    name.endsWith(".ppt") ||
    name.endsWith(".pptx")
  ) {
    return "office";
  }
  if (mime.includes("zip") || name.endsWith(".zip")) return "zip";
  return "other";
}

type DocxBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "table"; rows: string[][] };

function parseDocxXml(xmlText: string): DocxBlock[] {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  const body = doc.getElementsByTagName("w:body")[0];
  if (!body) return [];

  const blocks: DocxBlock[] = [];
  for (const child of Array.from(body.children)) {
    if (child.tagName === "w:p") {
      const styleEl = child.getElementsByTagName("w:pStyle")[0];
      const styleVal = styleEl?.getAttribute("w:val") ?? "";
      const texts = Array.from(child.getElementsByTagName("w:t"))
        .map((t) => t.textContent ?? "")
        .join("");
      if (!texts.trim()) continue;
      if (styleVal.toLowerCase().includes("heading") || styleVal.toLowerCase().includes("title")) {
        blocks.push({ type: "heading", text: texts });
      } else {
        blocks.push({ type: "paragraph", text: texts });
      }
    } else if (child.tagName === "w:tbl") {
      const rows: string[][] = [];
      for (const tr of Array.from(child.getElementsByTagName("w:tr"))) {
        const cells = Array.from(tr.getElementsByTagName("w:tc")).map((tc) =>
          Array.from(tc.getElementsByTagName("w:t"))
            .map((t) => t.textContent ?? "")
            .join(" ")
            .trim(),
        );
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) blocks.push({ type: "table", rows });
    }
  }
  return blocks;
}

type ExcelData = {
  sheets: { name: string; rows: string[][]; truncated: boolean }[];
};

type ZipEntry = {
  name: string;
  size: number;
  dir: boolean;
};

export function FilePreviewModal({
  file,
  files,
  onSelectFile,
  onClose,
}: {
  file: ProjectFileRow | null;
  files: ProjectFileRow[];
  onSelectFile: (file: ProjectFileRow) => void;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [excelData, setExcelData] = useState<ExcelData | null>(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [docxBlocks, setDocxBlocks] = useState<DocxBlock[] | null>(null);
  const [useOfficeViewer, setUseOfficeViewer] = useState(false);
  const [zipEntries, setZipEntries] = useState<ZipEntry[] | null>(null);
  const [downloading, setDownloading] = useState(false);

  const currentIndex = file ? files.findIndex((f) => f.id === file.id) : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < files.length - 1;

  useEffect(() => {
    if (!file) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      const prevFile = hasPrev ? files[currentIndex - 1] : undefined;
      const nextFile = hasNext ? files[currentIndex + 1] : undefined;
      if (e.key === "ArrowLeft" && prevFile) onSelectFile(prevFile);
      if (e.key === "ArrowRight" && nextFile) onSelectFile(nextFile);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [file, files, currentIndex, hasPrev, hasNext, onClose, onSelectFile]);

  useEffect(() => {
    if (!file) return;
    const kind = detectFileKind(file);
    let cancelled = false;

    setLoading(false);
    setError(null);
    setExcelData(null);
    setActiveSheet(0);
    setDocxBlocks(null);
    setZipEntries(null);
    setUseOfficeViewer((kind === "docx" || kind === "office") && canUseOfficeOnlineViewer(file.fileUrl));

    if (kind === "excel") {
      setLoading(true);
      fetch(file.fileUrl)
        .then((res) => {
          if (!res.ok) throw new Error("Gagal mengambil file.");
          return res.arrayBuffer();
        })
        .then((buf) => {
          if (cancelled) return;
          const wb = XLSX.read(buf, { type: "array" });
          const sheets = wb.SheetNames.map((name) => {
            const ws = wb.Sheets[name];
            if (!ws) return { name, rows: [], truncated: false };
            const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" });
            const maxRows = 300;
            const sliced = rawRows.slice(0, maxRows).map((r) => r.map((c) => String(c ?? "")));
            return { name, rows: sliced, truncated: rawRows.length > maxRows };
          });
          setExcelData({ sheets });
        })
        .catch(() => {
          if (!cancelled) setError("Tidak dapat memuat pratinjau spreadsheet.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (kind === "docx") {
      setLoading(true);
      fetch(file.fileUrl)
        .then((res) => {
          if (!res.ok) throw new Error("Gagal mengambil file.");
          return res.arrayBuffer();
        })
        .then((buf) => JSZip.loadAsync(buf))
        .then((zip) => {
          const docXml = zip.file("word/document.xml");
          if (!docXml) throw new Error("Format DOCX tidak valid.");
          return docXml.async("string");
        })
        .then((xml) => {
          if (cancelled) return;
          setDocxBlocks(parseDocxXml(xml));
        })
        .catch(() => {
          if (!cancelled) setError("Tidak dapat membaca isi dokumen Word secara lokal.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (kind === "zip") {
      setLoading(true);
      fetch(file.fileUrl)
        .then((res) => {
          if (!res.ok) throw new Error("Gagal mengambil file.");
          return res.arrayBuffer();
        })
        .then((buf) => JSZip.loadAsync(buf))
        .then((zip) => {
          if (cancelled) return;
          const entries: ZipEntry[] = [];
          zip.forEach((relativePath, zipObj) => {
            entries.push({
              name: relativePath,
              size: (zipObj as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0,
              dir: zipObj.dir,
            });
          });
          setZipEntries(entries);
        })
        .catch(() => {
          if (!cancelled) setError("Tidak dapat membaca isi arsip ZIP.");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) return null;

  const kind = detectFileKind(file);
  const Icon = fileTypeIcon(file.mimeType);
  const canOfficeEmbed = (kind === "docx" || kind === "office") && canUseOfficeOnlineViewer(file.fileUrl);
  const officeViewerUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(file.fileUrl)}`;

  async function handleDownload() {
    if (!file || downloading) return;
    setDownloading(true);
    try {
      await downloadFileWithName(file.fileUrl, file.fileName);
    } finally {
      setDownloading(false);
    }
  }

  function copyLink() {
    const absoluteUrl = new URL(file!.fileUrl, window.location.origin).toString();
    navigator.clipboard.writeText(absoluteUrl).then(
      () => toast.success("Tautan file disalin."),
      () => toast.error("Gagal menyalin tautan."),
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted">
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{file.fileName}</p>
              <p className="text-xs text-muted-foreground">
                {fileSize(file.fileSize)} &middot; {file.uploaderName ?? "User"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {kind === "docx" && canOfficeEmbed ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setUseOfficeViewer((v) => !v)}
              >
                {useOfficeViewer ? "Mode Teks Cepat" : "Office Viewer"}
              </Button>
            ) : null}

            {files.length > 1 ? (
              <div className="mr-1 flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasPrev}
                  onClick={() => {
                    const prevFile = files[currentIndex - 1];
                    if (hasPrev && prevFile) onSelectFile(prevFile);
                  }}
                  title="File sebelumnya"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-1 text-xs text-muted-foreground">
                  {currentIndex + 1}/{files.length}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasNext}
                  onClick={() => {
                    const nextFile = files[currentIndex + 1];
                    if (hasNext && nextFile) onSelectFile(nextFile);
                  }}
                  title="File berikutnya"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            ) : null}

            <Button type="button" variant="ghost" size="icon-sm" onClick={copyLink} title="Salin tautan">
              <Copy className="h-4 w-4" />
            </Button>
            <Button asChild variant="ghost" size="icon-sm" title="Buka di tab baru">
              <a
                href={buildFileAccessUrl(file.fileUrl, { fileName: file.fileName })}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={downloading}
              onClick={() => void handleDownload()}
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Unduh</span>
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} title="Tutup">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-muted/30 p-4">
          {kind === "image" ? (
            <div className="flex min-h-[50vh] items-center justify-center">
              <img
                src={file.fileUrl}
                alt={file.fileName}
                className="max-h-[75vh] max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          ) : kind === "pdf" ? (
            <iframe
              src={file.fileUrl}
              title={file.fileName}
              className="h-[75vh] w-full rounded-lg border border-border/60 bg-white"
            />
          ) : (kind === "docx" || kind === "office") && useOfficeViewer ? (
            <iframe
              src={officeViewerUrl}
              title={file.fileName}
              className="h-[75vh] w-full rounded-lg border border-border/60 bg-white"
            />
          ) : loading ? (
            <div className="flex h-[50vh] flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span>Memuat pratinjau file...</span>
            </div>
          ) : error ? (
            <div className="flex h-[50vh] flex-col items-center justify-center gap-3 text-center">
              <FileWarning className="h-10 w-10 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button
                type="button"
                size="sm"
                disabled={downloading}
                onClick={() => void handleDownload()}
              >
                {downloading ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-4 w-4" />
                )}
                Unduh File
              </Button>
            </div>
          ) : kind === "excel" && excelData ? (
            <div className="space-y-3">
              {excelData.sheets.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {excelData.sheets.map((s, idx) => (
                    <Button
                      key={s.name}
                      type="button"
                      size="sm"
                      variant={idx === activeSheet ? "default" : "outline"}
                      onClick={() => setActiveSheet(idx)}
                    >
                      {s.name}
                    </Button>
                  ))}
                </div>
              ) : null}
              {excelData.sheets[activeSheet] ? (
                <div className="overflow-auto rounded-lg border border-border bg-background">
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {excelData.sheets[activeSheet].rows.map((row, rIdx) => (
                        <tr key={rIdx} className={rIdx === 0 ? "bg-muted/60 font-medium" : "border-t border-border/50"}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="max-w-[260px] truncate border-r border-border/40 px-2.5 py-1.5">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {excelData.sheets[activeSheet].truncated ? (
                    <p className="border-t border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      Menampilkan 300 baris pertama. Unduh file untuk melihat seluruh data.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : kind === "docx" && docxBlocks ? (
            <div className="mx-auto max-w-3xl space-y-3 rounded-lg border border-border bg-background p-6 shadow-xs">
              {docxBlocks.length === 0 ? (
                <p className="text-sm text-muted-foreground">Dokumen tidak memiliki teks yang dapat ditampilkan.</p>
              ) : (
                docxBlocks.map((block, idx) =>
                  block.type === "heading" ? (
                    <h3 key={idx} className="text-base font-semibold text-foreground">
                      {block.text}
                    </h3>
                  ) : block.type === "paragraph" ? (
                    <p key={idx} className="text-sm leading-relaxed text-foreground/90">
                      {block.text}
                    </p>
                  ) : (
                    <div key={idx} className="overflow-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-xs">
                        <tbody>
                          {block.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="border-t border-border/60 first:border-t-0">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="border-r border-border/50 px-2.5 py-1.5 last:border-r-0">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ),
                )
              )}
            </div>
          ) : kind === "zip" && zipEntries ? (
            <div className="mx-auto max-w-2xl rounded-lg border border-border bg-background p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-medium">Isi Arsip ZIP</p>
                <Badge variant="secondary">{zipEntries.length} item</Badge>
              </div>
              <div className="max-h-[60vh] divide-y divide-border/50 overflow-auto text-xs">
                {zipEntries.map((entry) => (
                  <div key={entry.name} className="flex items-center justify-between py-2">
                    <span className="truncate font-mono">{entry.name}</span>
                    {!entry.dir && entry.size > 0 ? (
                      <span className="ml-3 shrink-0 text-muted-foreground">{fileSize(entry.size)}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex h-[50vh] flex-col items-center justify-center gap-3 text-center">
              <Icon className="h-12 w-12 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">{file.fileName}</p>
                <p className="text-xs text-muted-foreground">
                  Pratinjau langsung belum tersedia untuk format file ini.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={downloading}
                onClick={() => void handleDownload()}
              >
                {downloading ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-4 w-4" />
                )}
                Unduh File
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
