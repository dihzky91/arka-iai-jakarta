"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { importHistoricalBatches } from "@/server/actions/sertifikat/nomor/batches";

type ParsedRow = {
  lineNumber: number;
  programName: string;
  classLabel: string;
  angkatan: number;
  classTypeCode: string;
  prefix: string;
  endPrefix?: string;
  startSerial: number;
  endSerial: number;
  quantity: number;
  note?: string;
};

type ParseResult = {
  valid: ParsedRow[];
  errors: Array<{ lineNumber: number; raw: string; reason: string }>;
};

function inferProgramName(classLabel: string): string {
  const upper = classLabel.toUpperCase();
  if (upper.includes("BFA")) return "BFA";
  if (/^C\s+\d+/i.test(classLabel.trim()) || upper.includes("BREVET C")) {
    return "Brevet C";
  }
  return "Brevet AB";
}

function parseHistoricalText(rawText: string): ParseResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const valid: ParsedRow[] = [];
  const errors: Array<{ lineNumber: number; raw: string; reason: string }> = [];

  lines.forEach((line, idx) => {
    const lineNumber = idx + 1;
    // Skip header lines like "NO | ANGKATAN | NOMOR"
    if (/^(no\.?\b|angkatan\b|nomor\b|20\d{2}$)/i.test(line)) {
      return;
    }

    // Split by tab or CSV comma/semicolon
    const cols = line.includes("\t")
      ? line.split("\t").map((c) => c.trim()).filter(Boolean)
      : line.split(/[;,]/).map((c) => c.trim()).filter(Boolean);

    // Find the column that contains two certificate numbers (e.g. "22302.3855 - 22302.3862" or "22302.3855 22302.3862")
    const rangeRegex = /(\d{3,6})\.(\d+)\s*[-\s]+\s*(\d{3,6})\.(\d+)/;
    let rangeMatch: RegExpMatchArray | null = null;
    let rangeColIndex = -1;

    for (let i = 0; i < cols.length; i++) {
      const m = cols[i]!.match(rangeRegex);
      if (m) {
        rangeMatch = m;
        rangeColIndex = i;
        break;
      }
    }

    // Fallback: match directly on whole line
    if (!rangeMatch) {
      rangeMatch = line.match(rangeRegex);
    }

    if (!rangeMatch) {
      errors.push({
        lineNumber,
        raw: line,
        reason: "Format rentang nomor tidak dikenali (contoh: 23902.4218 - 23902.4230).",
      });
      return;
    }

    const prefix1 = rangeMatch[1]!;
    const startSerial = parseInt(rangeMatch[2]!, 10);
    const prefix2 = rangeMatch[3]!;
    const endSerial = parseInt(rangeMatch[4]!, 10);

    if (prefix1.length < 3) {
      errors.push({
        lineNumber,
        raw: line,
        reason: `Prefix "${prefix1}" minimal 3 digit (angkatan + kode kelas 2 digit).`,
      });
      return;
    }

    if (endSerial < startSerial) {
      errors.push({
        lineNumber,
        raw: line,
        reason: `Serial akhir (${endSerial}) lebih kecil dari serial awal (${startSerial}).`,
      });
      return;
    }

    const classTypeCode = prefix1.slice(-2);
    const angkatan = parseInt(prefix1.slice(0, -2), 10);
    if (!Number.isInteger(angkatan) || angkatan < 1 || angkatan > 999) {
      errors.push({
        lineNumber,
        raw: line,
        reason: `Angkatan dari prefix "${prefix1}" tidak valid.`,
      });
      return;
    }

    let classLabel = "";
    if (rangeColIndex > 0) {
      // Pick the column right before the range column (skipping leading row number if 3 cols)
      classLabel = cols[rangeColIndex - 1]!;
    } else {
      classLabel = line.replace(rangeRegex, "").replace(/^\d+\s+/, "").trim();
    }
    if (!classLabel) {
      classLabel = `Angkatan ${angkatan} (${classTypeCode})`;
    }

    valid.push({
      lineNumber,
      programName: inferProgramName(classLabel),
      classLabel,
      angkatan,
      classTypeCode,
      prefix: prefix1,
      endPrefix: prefix1 !== prefix2 ? prefix2 : undefined,
      startSerial,
      endSerial,
      quantity: endSerial - startSerial + 1,
      note:
        prefix1 !== prefix2
          ? `Prefix custom (${prefix1} → ${prefix2})`
          : undefined,
    });
  });

  return { valid, errors };
}

/**
 * Dialog untuk mengimpor data historis batch nomor sertifikat dari Google Sheets / CSV.
 */
export function ImportHistoricalBatchesDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [rawText, setRawText] = useState("");
  const [isPending, startTransition] = useTransition();

  const parsed = useMemo(() => parseHistoricalText(rawText), [rawText]);

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function handleImport() {
    const parsedYear = Number(year);
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      toast.error("Tahun harus antara 2000–2100.");
      return;
    }
    if (parsed.valid.length === 0) {
      toast.error("Belum ada baris valid untuk diimpor.");
      return;
    }

    startTransition(async () => {
      const result = await importHistoricalBatches({
        year: parsedYear,
        rows: parsed.valid.map((r) => ({
          programName: r.programName,
          classLabel: r.classLabel,
          angkatan: r.angkatan,
          classTypeCode: r.classTypeCode,
          prefix: r.prefix,
          endPrefix: r.endPrefix,
          startSerial: r.startSerial,
          endSerial: r.endSerial,
        })),
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(
        `Import ${parsedYear} selesai: ${result.data.importedBatches} batch (${result.data.importedItems} nomor) ditambahkan${
          result.data.skippedItems > 0
            ? `, ${result.data.skippedItems} nomor duplikat dilewati`
            : ""
        }.`,
      );
      setOpen(false);
      setRawText("");
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          Import Historis
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            Import Data Historis Penomoran Sertifikat
          </DialogTitle>
          <DialogDescription>
            Copy-paste langsung baris dari Google Sheets / Excel (atau upload CSV/TSV). Nomor yang sudah ada di sistem otomatis dilewati, dan serial global berjalan tidak akan dimundurkan.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 py-2 pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="hist-year">Tahun Rekap</Label>
              <Input
                id="hist-year"
                type="number"
                min={2000}
                max={2100}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hist-file">Atau Upload File (.csv / .tsv / .txt)</Label>
              <Input
                id="hist-file"
                type="file"
                accept=".csv,.tsv,.txt"
                onChange={handleFileUpload}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hist-paste">Paste Data dari Spreadsheet</Label>
            <Textarea
              id="hist-paste"
              rows={6}
              className="[field-sizing:fixed] h-36 overflow-y-auto resize-y font-mono text-xs"
              placeholder={
                "194\t223 REG. SIANG\t22302.3855 22302.3862\n199\tBFA 18 REG. PAGI\t1801.3928 - 1801.3940\n208\tAB 01 Eksekutif IHT\t0101.4062-0101.4080"
              }
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>

          {rawText.trim() ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {parsed.valid.length} baris valid
                </Badge>
                {parsed.errors.length > 0 ? (
                  <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">
                    <AlertCircle className="mr-1 h-3 w-3" />
                    {parsed.errors.length} baris gagal dibaca
                  </Badge>
                ) : null}
              </div>

              {parsed.valid.length > 0 ? (
                <div className="max-h-40 overflow-y-auto rounded-lg border border-border/60 text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-muted/50 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Program</th>
                        <th className="px-2.5 py-1.5">Kelas</th>
                        <th className="px-2.5 py-1.5">Rentang Nomor</th>
                        <th className="px-2.5 py-1.5 text-right">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {parsed.valid.map((r) => (
                        <tr key={`${r.lineNumber}-${r.prefix}-${r.startSerial}`}>
                          <td className="px-2.5 py-1.5">{r.programName}</td>
                          <td className="px-2.5 py-1.5">{r.classLabel}</td>
                          <td className="px-2.5 py-1.5 font-mono">
                            {r.prefix}.{r.startSerial} - {r.endPrefix ?? r.prefix}.{r.endSerial}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">{r.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {parsed.errors.length > 0 ? (
                <div className="max-h-24 overflow-y-auto rounded-lg border border-red-200 bg-red-50/50 p-2 text-xs text-red-700 space-y-1">
                  {parsed.errors.map((err) => (
                    <p key={err.lineNumber}>
                      Baris {err.lineNumber}: {err.reason}
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={handleImport}
            disabled={isPending || parsed.valid.length === 0}
          >
            {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Import {parsed.valid.length} Batch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
