"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { type ColumnDef } from "@tanstack/react-table";
import {
  Download,
  Eye,
  MoreHorizontal,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { deleteInstructor } from "@/server/actions/jadwal-otomatis/instructors";
import { exportInstructors } from "@/server/actions/jadwal-otomatis/instructors-export";
import { InstrukturImportDialog } from "./InstrukturImportDialog";
import { formatTanggalPendek } from "@/lib/utils";

type ExpertiseItem = {
  programId: string;
  programName: string | null;
  materiBlock: string;
  level: string;
};

type InstrukturTableRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  expertiseCount: number;
  expertiseSummary: ExpertiseItem[];
  primaryProgram: string | null;
  rateCount: number;
  hasRate: boolean;
  bankAccountCount: number;
  hasBankAccount: boolean;
  weeklySessions: number;
  monthlySessions: number;
  activeClassCount: number;
  nextSessionDate: string | null;
};

interface InstrukturTableProps {
  initialData: InstrukturTableRow[];
  canManage: boolean;
  canExport: boolean;
}

export function InstrukturTable({
  initialData,
  canManage,
  canExport,
}: InstrukturTableProps) {
  const router = useRouter();
  const [deleteTarget, setDeleteTarget] =
    useState<InstrukturTableRow | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [isExporting, startExportTransition] = useTransition();
  const [importOpen, setImportOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("__all__");
  const [filterProgram, setFilterProgram] = useState("__all__");
  const [filterLevel, setFilterLevel] = useState("__all__");
  const [filterRate, setFilterRate] = useState("__all__");
  const [filterBank, setFilterBank] = useState("__all__");

  const programOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of initialData) {
      for (const expertise of item.expertiseSummary) {
        if (expertise.programName) set.add(expertise.programName);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [initialData]);

  const filteredData = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return initialData.filter((item) => {
      if (filterStatus === "active" && !item.isActive) return false;
      if (filterStatus === "inactive" && item.isActive) return false;
      if (
        filterProgram !== "__all__" &&
        !item.expertiseSummary.some(
          (expertise) => expertise.programName === filterProgram,
        )
      ) {
        return false;
      }
      if (
        filterLevel !== "__all__" &&
        !item.expertiseSummary.some(
          (expertise) => expertise.level === filterLevel,
        )
      ) {
        return false;
      }
      if (filterRate === "complete" && !item.hasRate) return false;
      if (filterRate === "missing" && item.hasRate) return false;
      if (filterBank === "available" && !item.hasBankAccount) return false;
      if (filterBank === "missing" && item.hasBankAccount) return false;
      if (query) {
        const haystack = [
          item.name,
          item.email ?? "",
          item.phone ?? "",
          item.primaryProgram ?? "",
          ...item.expertiseSummary.flatMap((expertise) => [
            expertise.programName ?? "",
            expertise.materiBlock,
            expertise.level,
          ]),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [
    initialData,
    searchQuery,
    filterStatus,
    filterProgram,
    filterLevel,
    filterRate,
    filterBank,
  ]);

  const columns = useMemo<ColumnDef<InstrukturTableRow>[]>(() => {
    const base: ColumnDef<InstrukturTableRow>[] = [
      {
        accessorKey: "name",
        header: "Nama",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <p className="font-medium">{row.original.name}</p>
            <p className="text-xs text-muted-foreground">
              {row.original.email ?? row.original.phone ?? "-"}
            </p>
          </div>
        ),
      },
      {
        id: "keahlian",
        header: "Keahlian",
        cell: ({ row }) => (
          <div className="space-y-1">
            <p className="text-sm">{row.original.primaryProgram ?? "-"}</p>
            <Badge variant="outline" className="text-[10px]">
              {row.original.expertiseCount} keahlian
            </Badge>
          </div>
        ),
      },
      {
        id: "tarif",
        header: "Tarif",
        cell: ({ row }) =>
          row.original.hasRate ? (
            <Badge variant="secondary">{row.original.rateCount} tarif</Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Belum
            </Badge>
          ),
      },
      {
        id: "rekening",
        header: "Rekening",
        cell: ({ row }) =>
          row.original.hasBankAccount ? (
            <Badge variant="secondary">Ada</Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Belum
            </Badge>
          ),
      },
      {
        id: "workload",
        header: "Beban Kerja",
        cell: ({ row }) => (
          <div className="text-xs">
            <p>
              7h:{" "}
              <span className="tabular-nums">
                {row.original.weeklySessions}
              </span>{" "}
              sesi
            </p>
            <p>
              30h:{" "}
              <span className="tabular-nums">
                {row.original.monthlySessions}
              </span>{" "}
              sesi
            </p>
          </div>
        ),
      },
      {
        accessorKey: "activeClassCount",
        header: "Kelas Aktif",
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.activeClassCount}</span>
        ),
      },
      {
        id: "nextSession",
        header: "Sesi Berikutnya",
        cell: ({ row }) =>
          row.original.nextSessionDate ? (
            <span className="whitespace-nowrap text-sm">
              {formatTanggalPendek(row.original.nextSessionDate)}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">-</span>
          ),
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant={row.original.isActive ? "default" : "secondary"}>
            {row.original.isActive ? "Aktif" : "Nonaktif"}
          </Badge>
        ),
      },
    ];

    base.push({
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() =>
                  router.push(`/jadwal-otomatis/instruktur/${row.original.id}`)
                }
              >
                <Eye className="mr-2 h-4 w-4" />
                Detail
              </DropdownMenuItem>
              {canManage ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setDeleteTarget(row.original)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Hapus
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    });

    return base;
  }, [canManage, router]);

  function handleDeleteConfirm() {
    if (!deleteTarget) return;
    startDeleteTransition(async () => {
      try {
        const result = await deleteInstructor(deleteTarget.id);
        if (!result.ok) {
          toast.error(result.error ?? "Gagal menghapus instruktur.");
          return;
        }
        if (result.mode === "deactivated") {
          toast.info(
            `Instruktur "${deleteTarget.name}" tidak bisa dihapus karena masih dipakai (${result.referenceCount} assignment). Status diubah jadi nonaktif.`,
          );
        } else {
          toast.success(`Instruktur "${deleteTarget.name}" dihapus.`);
        }
        setDeleteTarget(null);
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal menghapus instruktur.",
        );
      }
    });
  }

  function handleExport() {
    startExportTransition(async () => {
      try {
        const result = await exportInstructors();
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        const binary = atob(result.data.xlsxBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = result.data.fileName;
        anchor.click();
        URL.revokeObjectURL(url);
        toast.success("Data instruktur berhasil diexport.");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Gagal export instruktur.",
        );
      }
    });
  }

  return (
    <>
      <Card className="rounded-[24px]">
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Cari nama, email, telepon, keahlian..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {canManage && (
                <Button
                  variant="outline"
                  onClick={() => setImportOpen(true)}
                >
                  <Upload className="h-4 w-4 mr-1" />
                  Import
                </Button>
              )}
              {canExport && (
                <Button
                  variant="outline"
                  onClick={handleExport}
                  disabled={isExporting}
                >
                  <Download className="h-4 w-4 mr-1" />
                  {isExporting ? "Mengexport..." : "Export"}
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="h-9 w-[130px] text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Status</SelectItem>
                <SelectItem value="active">Aktif</SelectItem>
                <SelectItem value="inactive">Nonaktif</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterProgram} onValueChange={setFilterProgram}>
              <SelectTrigger className="h-9 w-[155px] text-xs">
                <SelectValue placeholder="Program" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Program</SelectItem>
                {programOptions.map((program) => (
                  <SelectItem key={program} value={program}>
                    {program}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filterLevel} onValueChange={setFilterLevel}>
              <SelectTrigger className="h-9 w-[130px] text-xs">
                <SelectValue placeholder="Level" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Level</SelectItem>
                <SelectItem value="basic">Basic</SelectItem>
                <SelectItem value="middle">Middle</SelectItem>
                <SelectItem value="senior">Senior</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterRate} onValueChange={setFilterRate}>
              <SelectTrigger className="h-9 w-[150px] text-xs">
                <SelectValue placeholder="Tarif" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Tarif</SelectItem>
                <SelectItem value="complete">Sudah ada</SelectItem>
                <SelectItem value="missing">Belum ada</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterBank} onValueChange={setFilterBank}>
              <SelectTrigger className="h-9 w-[160px] text-xs">
                <SelectValue placeholder="Rekening" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Semua Rekening</SelectItem>
                <SelectItem value="available">Sudah ada</SelectItem>
                <SelectItem value="missing">Belum ada</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DataTable
            columns={columns}
            data={filteredData}
            emptyMessage="Belum ada instruktur yang sesuai filter."
          />
        </CardContent>
      </Card>

      <InstrukturImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => router.refresh()}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Instruktur?</DialogTitle>
            <DialogDescription>
              Instruktur{" "}
              <span className="font-medium">{deleteTarget?.name}</span> akan
              dihapus permanen. Jika masih terhubung ke jadwal, sistem otomatis
              mengubah menjadi nonaktif.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
            >
              {isDeleting ? "Menghapus..." : "Hapus"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
