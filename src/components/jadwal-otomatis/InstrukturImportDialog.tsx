"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import {
  importInstructorRows,
  previewInstructorImport,
  type InstructorImportPreviewRow,
  type InstructorImportRow,
} from "@/server/actions/jadwal-otomatis/instructors-import";

interface InstrukturImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

const TEMPLATE_ROWS = [
  {
    nama: "Contoh Instruktur",
    email: "instruktur@example.com",
    telepon: "08123456789",
    program: "Brevet AB",
    blok_materi: "PPh OP",
    level: "middle",
  },
];

function mapRecord(record: Record<string, unknown>): InstructorImportRow {
  const normalized = new Map<string, unknown>(
    Object.entries(record).map(
      ([key, value]) => [key.trim().toLowerCase(), value] as const,
    ),
  );
  const get = (key: string) => String(normalized.get(key) ?? "").trim();
  return {
    rowNumber: 0,
    nama: get("nama"),
    email: get("email"),
    telepon: get("telepon"),
    program: get("program"),
    blokMateri:
      get("blok_materi") || get("blok materi") || get("materi"),
    level: get("level") || "middle",
  };
}

export function InstrukturImportDialog({
  open,
  onOpenChange,
  onImported,
}: InstrukturImportDialogProps) {
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<InstructorImportPreviewRow[]>([]);
  const [fileName, setFileName] = useState("");

  const summary = useMemo(
    () => ({
      total: preview.length,
      valid: preview.filter((row) => row.status === "valid").length,
      duplicate: preview.filter((row) => row.status === "duplicate").length,
      error: preview.filter((row) => row.status === "error").length,
    }),
    [preview],
  );

  function reset() {
    setPreview([]);
    setFileName("");
  }

  function handleDownloadTemplate() {
    startTransition(async () => {
      const XLSX = await import("xlsx");
      const workbook = XLSX.utils.book_new();
      const worksheet = XLSX.utils.json_to_sheet(TEMPLATE_ROWS);
      XLSX.utils.book_append_sheet(workbook, worksheet, "Template Instruktur");
      XLSX.writeFile(workbook, "template-import-instruktur.xlsx");
    });
  }

  function handleFile(file: File | null) {
    if (!file) return;
    startTransition(async () => {
      try {
        const XLSX = await import("xlsx");
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          toast.error("File tidak memiliki sheet.");
          return;
        }
        const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(
          workbook.Sheets[firstSheet]!,
          { defval: "" },
        );
        const rows = records
          .map((record) => mapRecord(record))
          .filter((row) =>
            [row.nama, row.email, row.program, row.blokMateri].some(Boolean),
          )
          .slice(0, 1000)
          .map((row, index) => ({ ...row, rowNumber: index + 2 }));

        if (rows.length === 0) {
          toast.error("Tidak ada baris yang bisa dibaca.");
          return;
        }

        const result = await previewInstructorImport(rows);
        setFileName(file.name);
        setPreview(result);
        toast.success(`${rows.length} baris dimuat untuk preview.`);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Gagal membaca file import.",
        );
      }
    });
  }

  function handleImport() {
    const validRows = preview.filter((row) => row.status === "valid");
    if (validRows.length === 0) {
      toast.error("Tidak ada baris valid untuk diimport.");
      return;
    }
    startTransition(async () => {
      try {
        const result = await importInstructorRows(validRows);
        toast.success(
          `${result.data.inserted} instruktur ditambahkan, ${result.data.skipped} dilewati.`,
        );
        if (result.data.errors.length > 0) {
          toast.warning(result.data.errors[0]);
        }
        reset();
        onOpenChange(false);
        onImported();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal import instruktur.",
        );
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) {
          reset();
          onOpenChange(false);
        }
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import Instruktur</DialogTitle>
          <DialogDescription>
            Satu baris = satu keahlian. Baris dengan email sama akan digabung
            menjadi satu instruktur. Instruktur yang sudah ada akan dilewati.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadTemplate}
              disabled={pending}
            >
              <Download className="h-4 w-4 mr-1" />
              Template
            </Button>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted/50">
              <Upload className="h-4 w-4" />
              Pilih File
              <Input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  handleFile(file);
                  event.target.value = "";
                }}
              />
            </label>
            {fileName && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {fileName}
              </span>
            )}
          </div>

          {preview.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="secondary">Total {summary.total}</Badge>
                <Badge className="bg-emerald-600">Valid {summary.valid}</Badge>
                <Badge variant="outline">Duplikat {summary.duplicate}</Badge>
                <Badge variant="destructive">Error {summary.error}</Badge>
              </div>

              <div className="max-h-64 overflow-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/60">
                    <tr className="text-left">
                      <th className="px-2 py-1.5">Baris</th>
                      <th className="px-2 py-1.5">Nama</th>
                      <th className="px-2 py-1.5">Program</th>
                      <th className="px-2 py-1.5">Blok</th>
                      <th className="px-2 py-1.5">Level</th>
                      <th className="px-2 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 200).map((row) => (
                      <tr key={row.rowNumber} className="border-t">
                        <td className="px-2 py-1.5">{row.rowNumber}</td>
                        <td className="px-2 py-1.5">{row.nama || "-"}</td>
                        <td className="px-2 py-1.5">{row.program || "-"}</td>
                        <td className="px-2 py-1.5">{row.blokMateri || "-"}</td>
                        <td className="px-2 py-1.5">{row.normalizedLevel}</td>
                        <td className="px-2 py-1.5">
                          <span
                            className={
                              row.status === "valid"
                                ? "text-emerald-600"
                                : row.status === "duplicate"
                                  ? "text-amber-600"
                                  : "text-destructive"
                            }
                          >
                            {row.status}
                          </span>
                          {row.issues.length > 0 && (
                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                              {row.issues.join(" ")}
                            </p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {pending && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memproses...
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
            disabled={pending}
          >
            Batal
          </Button>
          <Button
            onClick={handleImport}
            disabled={pending || summary.valid === 0}
          >
            Import Valid ({summary.valid})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
