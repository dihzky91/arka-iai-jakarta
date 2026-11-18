"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import {
  Link2,
  Link2Off,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  UserX,
  Search,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { PengawasForm } from "./PengawasForm";
import {
  deletePengawas,
  linkPengawasToUser,
  unlinkPengawasUser,
  searchUsersForPengawas,
  type PengawasRow,
} from "@/server/actions/jadwal-ujian/pengawas";

interface PengawasManagerProps {
  initialData: PengawasRow[];
  canManage: boolean;
}

type FormState =
  | { open: false }
  | { open: true; mode: "create" }
  | { open: true; mode: "edit"; row: PengawasRow };

type UserSearchResult = {
  id: string;
  namaLengkap: string;
  email: string;
  jabatan: string | null;
  linkedPengawasId: string | null;
  linkedPengawasNama: string | null;
};

export function PengawasManager({ initialData, canManage }: PengawasManagerProps) {
  const [formState, setFormState] = useState<FormState>({ open: false });
  const [deleteTarget, setDeleteTarget] = useState<PengawasRow | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();

  // Link dialog state
  const [linkTarget, setLinkTarget] = useState<PengawasRow | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<PengawasRow | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [isSearching, startSearchTransition] = useTransition();
  const [isLinking, startLinkTransition] = useTransition();
  const [isUnlinking, startUnlinkTransition] = useTransition();
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestRef = useRef(0);

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  function resetSearch() {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchRequestRef.current += 1;
    setSearchQuery("");
    setSearchResults([]);
  }

  function handleSearch(q: string) {
    setSearchQuery(q);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    const trimmed = q.trim();
    if (trimmed.length < 2) {
      searchRequestRef.current += 1;
      setSearchResults([]);
      return;
    }

    const requestId = ++searchRequestRef.current;
    searchTimeoutRef.current = setTimeout(() => {
      startSearchTransition(async () => {
        try {
          const results = await searchUsersForPengawas(trimmed);
          if (requestId === searchRequestRef.current) {
            setSearchResults(results as UserSearchResult[]);
          }
        } catch {
          if (requestId === searchRequestRef.current) {
            setSearchResults([]);
            toast.error("Gagal mencari user.");
          }
        }
      });
    }, 300);
  }

  function handleLinkUser(user: UserSearchResult) {
    if (!linkTarget) return;
    startLinkTransition(async () => {
      try {
        const res = await linkPengawasToUser({ pengawasId: linkTarget.id, userId: user.id });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Pengawas berhasil dihubungkan ke akun ${user.namaLengkap}.`);
        setLinkTarget(null);
        resetSearch();
      } catch {
        toast.error("Gagal menghubungkan pengawas ke akun.");
      }
    });
  }

  function handleUnlinkConfirm() {
    if (!unlinkTarget) return;
    startUnlinkTransition(async () => {
      try {
        const res = await unlinkPengawasUser(unlinkTarget.id);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Koneksi akun "${unlinkTarget.nama}" dilepas.`);
        setUnlinkTarget(null);
      } catch {
        toast.error("Gagal melepas koneksi akun.");
      }
    });
  }

  const columns = useMemo<ColumnDef<PengawasRow>[]>(() => {
    const base: ColumnDef<PengawasRow>[] = [
      {
        accessorKey: "nama",
        header: "Nama Pengawas",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <span className="font-medium">{row.original.nama}</span>
            {row.original.userEmail && (
              <p className="text-xs text-muted-foreground">{row.original.userEmail}</p>
            )}
          </div>
        ),
      },
      {
        id: "statusAkun",
        header: "Status Akun",
        cell: ({ row }) =>
          row.original.userId ? (
            <Badge variant="secondary" className="gap-1 text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-900">
              <UserCheck className="h-3 w-3" />
              Terhubung
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1 text-muted-foreground">
              <UserX className="h-3 w-3" />
              Manual
            </Badge>
          ),
      },
      {
        accessorKey: "jumlahTugas",
        header: "Jml Tugas",
        cell: ({ row }) => (
          <Badge variant={row.original.jumlahTugas > 0 ? "secondary" : "outline"}>
            {row.original.jumlahTugas} tugas
          </Badge>
        ),
      },
      {
        accessorKey: "catatan",
        header: "Catatan",
        cell: ({ row }) =>
          row.original.catatan ? (
            <span className="text-sm text-muted-foreground line-clamp-1">
              {row.original.catatan}
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">—</span>
          ),
      },
    ];

    if (canManage) {
      base.push({
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm">
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="sr-only">Aksi</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => setFormState({ open: true, mode: "edit", row: row.original })}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Ubah Nama / Catatan
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {row.original.userId ? (
                  <DropdownMenuItem
                    onClick={() => setUnlinkTarget(row.original)}
                  >
                    <Link2Off className="mr-2 h-4 w-4" />
                    Lepas Koneksi Akun
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onClick={() => {
                      setLinkTarget(row.original);
                      resetSearch();
                    }}
                  >
                    <Link2 className="mr-2 h-4 w-4" />
                    Hubungkan ke Akun
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setDeleteTarget(row.original)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Hapus
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      });
    }

    return base;
  }, [canManage]);

  function handleDeleteConfirm() {
    if (!deleteTarget) return;
    startDeleteTransition(async () => {
      try {
        const res = await deletePengawas(deleteTarget.id);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        toast.success(`Pengawas "${deleteTarget.nama}" dihapus.`);
        setDeleteTarget(null);
      } catch {
        toast.error("Gagal menghapus pengawas.");
      }
    });
  }

  return (
    <>
      <Card className="rounded-[24px]">
        <CardContent className="pt-6">
          {canManage && (
            <div className="mb-4 flex justify-end">
              <Button onClick={() => setFormState({ open: true, mode: "create" })} className="w-full sm:w-auto">
                <Plus className="h-4 w-4" />
                Tambah Pengawas
              </Button>
            </div>
          )}
          <DataTable
            columns={columns}
            data={initialData}
            searchColumnId="nama"
            searchPlaceholder="Cari nama pengawas..."
            emptyMessage="Belum ada pengawas. Klik 'Tambah Pengawas' untuk memulai."
          />
        </CardContent>
      </Card>

      {/* Form Create / Edit */}
      <PengawasForm
        open={formState.open}
        onOpenChange={(open) => (open ? null : setFormState({ open: false }))}
        mode={formState.open ? formState.mode : "create"}
        initialData={formState.open && formState.mode === "edit" ? formState.row : null}
      />

      {/* Dialog: Link ke Akun User */}
      <Dialog
        open={!!linkTarget}
        onOpenChange={(open) => {
          if (!open && !isLinking) {
            setLinkTarget(null);
            resetSearch();
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-blue-600" />
              Hubungkan ke Akun
            </DialogTitle>
            <DialogDescription>
              Cari user berdasarkan nama atau email, lalu pilih untuk menghubungkan ke pengawas{" "}
              <span className="font-medium text-foreground">"{linkTarget?.nama}"</span>.
              Nama pengawas akan otomatis sinkron dari nama akun.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Ketik nama atau email user..."
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                className="pl-9"
                autoFocus
              />
              {isSearching && (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>

            {searchResults.length > 0 && (
              <div className="border rounded-lg divide-y max-h-64 overflow-y-auto">
                {searchResults.map((user) => {
                  const alreadyLinked = !!user.linkedPengawasId && user.linkedPengawasId !== linkTarget?.id;
                  return (
                    <button
                      key={user.id}
                      disabled={alreadyLinked || isLinking}
                      onClick={() => handleLinkUser(user)}
                      className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{user.namaLengkap}</p>
                        <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                        {user.jabatan && (
                          <p className="text-xs text-muted-foreground truncate">{user.jabatan}</p>
                        )}
                        {alreadyLinked && (
                          <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                            Sudah terhubung ke: {user.linkedPengawasNama}
                          </p>
                        )}
                      </div>
                      {!alreadyLinked && (
                        <span className="text-xs text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                          Pilih
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {searchQuery.length >= 2 && !isSearching && searchResults.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Tidak ada user ditemukan untuk "{searchQuery}"
              </p>
            )}

            {searchQuery.length < 2 && (
              <p className="text-xs text-muted-foreground text-center py-2">
                Ketik minimal 2 karakter untuk mulai mencari
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => { setLinkTarget(null); resetSearch(); }}
              disabled={isLinking}
            >
              Batal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Lepas Koneksi Akun */}
      <Dialog
        open={!!unlinkTarget}
        onOpenChange={(open) => { if (!open && !isUnlinking) setUnlinkTarget(null); }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lepas Koneksi Akun?</DialogTitle>
            <DialogDescription>
              Koneksi antara pengawas{" "}
              <span className="font-medium text-foreground">"{unlinkTarget?.nama}"</span>
              {unlinkTarget?.userEmail && (
                <> dan akun <span className="font-medium text-foreground">{unlinkTarget.userEmail}</span></>
              )}{" "}
              akan diputus. Nama pengawas tidak akan berubah, tapi tidak lagi terhubung ke akun tersebut.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setUnlinkTarget(null)}
              disabled={isUnlinking}
              className="w-full sm:w-auto"
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleUnlinkConfirm}
              disabled={isUnlinking}
              className="w-full sm:w-auto"
            >
              {isUnlinking ? "Melepas..." : "Lepas Koneksi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: Hapus */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !isDeleting) setDeleteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Pengawas?</DialogTitle>
            <DialogDescription>
              Pengawas{" "}
              <span className="font-medium text-foreground">{deleteTarget?.nama}</span>{" "}
              akan dihapus permanen. Aksi ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="w-full sm:w-auto">
              Batal
            </Button>
            <Button variant="destructive" onClick={handleDeleteConfirm} disabled={isDeleting} className="w-full sm:w-auto">
              {isDeleting ? "Menghapus..." : "Hapus"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
