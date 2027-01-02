"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Search, Filter, X, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  globalSearch,
  type SearchFilters,
  type SearchResult,
} from "@/server/actions/search";
import {
  getVisibleNavigationSections,
  type NavigationAccess,
} from "@/components/layout/navigation";
import { jenisSuratEnum } from "@/server/db/schema";
import { formatTanggalWaktuJakarta } from "@/lib/utils";

interface GlobalSearchProps extends NavigationAccess {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function normalizeSearchText(text: string) {
  return text
    .toLocaleLowerCase("id")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function GlobalSearch({
  open,
  onOpenChange,
  userRole,
  userCapabilities,
  isSuperAdmin,
  logbookViewAllowed,
  performanceAccess,
}: GlobalSearchProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<SearchFilters>({});
  const [response, setResponse] = useState<{
    request: object;
    results: SearchResult[];
    failed?: boolean;
  } | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const jenisSuratOptions = jenisSuratEnum.enumValues;
  const searchQuery = query.trim();
  const hasFilters = Boolean(filters.jenisSurat || filters.status);
  const canFilterLetters =
    isSuperAdmin ||
    userCapabilities.includes("surat_keluar:view") ||
    (userCapabilities.includes("surat_masuk:view") &&
      userCapabilities.includes("disposisi:view"));
  const canSearchRecords =
    canFilterLetters || userCapabilities.includes("disposisi:view");

  const sections = useMemo(
    () =>
      getVisibleNavigationSections({
        userRole,
        userCapabilities,
        isSuperAdmin,
        logbookViewAllowed,
        performanceAccess,
      }),
    [userRole, userCapabilities, isSuperAdmin, logbookViewAllowed, performanceAccess],
  );

  const menuResults = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery);
    if (!normalizedQuery) return [];

    const words = normalizedQuery.split(" ");
    const seenHrefs = new Set<string>();
    return sections
      .flatMap((section) =>
        section.items.flatMap((item) => {
          if (!item.active || seenHrefs.has(item.href)) return [];

          const label = normalizeSearchText(item.label);
          const path =
            item.href === "/dashboard" ? "dashboard beranda" : item.href;
          const keywords = normalizeSearchText(
            `${section.title} ${item.group ?? ""} ${item.label} ${path}`,
          );
          if (!words.every((word) => keywords.includes(word))) return [];

          seenHrefs.add(item.href);
          const rank =
            label === normalizedQuery
              ? 0
              : label.startsWith(normalizedQuery)
                ? 1
                : 2;
          return [{ item, section: section.title, rank }];
        }),
      )
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 12);
  }, [sections, searchQuery]);

  const request = useMemo(
    () =>
      open && canSearchRecords && (searchQuery || hasFilters)
        ? { ...filters, query: searchQuery || undefined }
        : null,
    [open, canSearchRecords, searchQuery, hasFilters, filters],
  );
  const completedSearch = response?.request === request ? response : null;
  const results = completedSearch?.results ?? [];
  const loading = request !== null && !completedSearch;

  useEffect(() => {
    if (!request) return;
    let current = true;

    const timer = setTimeout(async () => {
      try {
        const results = await globalSearch(request);
        if (current) setResponse({ request, results });
      } catch {
        if (current) setResponse({ request, results: [], failed: true });
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [request]);

  const handleResultClick = (href: string) => {
    router.push(href);
    onOpenChange(false);
    setQuery("");
  };

  const getTypeBadge = (type: string) => {
    const styles: Record<string, string> = {
      surat_keluar:
        "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
      surat_masuk:
        "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
      disposisi:
        "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
    };
    return styles[type] || "bg-gray-100 text-gray-800";
  };

  const getTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      surat_keluar: "Surat Keluar",
      surat_masuk: "Surat Masuk",
      disposisi: "Disposisi",
    };
    return labels[type] || type;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 gap-0">
        <DialogHeader className="px-4 pt-4 pb-0">
          <DialogTitle>Cari di ARKA</DialogTitle>
        </DialogHeader>

        <div className="p-4 space-y-4">
          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Cari di ARKA…"
              aria-label="Cari di ARKA"
              maxLength={200}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-10 pr-10"
              autoFocus
            />
            {query && (
              <button
                type="button"
                aria-label="Hapus kata pencarian"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2"
              >
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
              </button>
            )}
          </div>

          {/* Filters Toggle */}
          {canFilterLetters && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowFilters(!showFilters)}
                className={showFilters ? "bg-muted" : ""}
              >
                <Filter className="h-4 w-4 mr-2" />
                Filter surat
              </Button>
              {(filters.jenisSurat || filters.status) && (
                <Badge variant="secondary">
                  {
                    Object.keys(filters).filter(
                      (k) => filters[k as keyof SearchFilters],
                    ).length
                  }{" "}
                  filter aktif
                </Badge>
              )}
            </div>
          )}

          {/* Filters Panel */}
          {canFilterLetters && showFilters && (
            <div className="grid grid-cols-2 gap-3 p-3 bg-muted/50 rounded-lg">
              <div>
                <label className="text-sm font-medium mb-1.5 block">
                  Jenis Surat
                </label>
                <Select
                  value={filters.jenisSurat || "all"}
                  onValueChange={(v) =>
                    setFilters((f) => ({
                      ...f,
                      jenisSurat: v === "all" ? undefined : v,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Semua jenis" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua jenis</SelectItem>
                    {jenisSuratOptions.map((jenis) => (
                      <SelectItem key={jenis} value={jenis}>
                        {jenis.charAt(0).toUpperCase() + jenis.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium mb-1.5 block">
                  Status
                </label>
                <Select
                  value={filters.status || "all"}
                  onValueChange={(v) =>
                    setFilters((f) => ({
                      ...f,
                      status: v === "all" ? undefined : v,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Semua status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua status</SelectItem>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="diterima">Diterima</SelectItem>
                    <SelectItem value="diproses">Diproses</SelectItem>
                    <SelectItem value="selesai">Selesai</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Results */}
          <ScrollArea className="h-72">
            {menuResults.length > 0 && (
              <section aria-label="Hasil pencarian menu" className="space-y-1">
                {menuResults.map(({ item, section }) => (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => handleResultClick(item.href)}
                    className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <item.icon
                      className="size-5 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">
                        {item.label}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {section}
                      </span>
                    </span>
                  </button>
                ))}
              </section>
            )}
            {loading && (
              <div
                role="status"
                className="flex items-center justify-center py-5"
              >
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                <span className="sr-only">Mencari surat dan disposisi</span>
              </div>
            )}
            {results.length > 0 && (
              <section
                aria-label="Hasil pencarian surat dan disposisi"
                className="space-y-2"
              >
                {results.map((result) => (
                  <button
                    key={`${result.type}-${result.id}`}
                    type="button"
                    onClick={() => handleResultClick(result.url)}
                    className="w-full text-left p-3 rounded-lg hover:bg-muted transition-colors border border-transparent hover:border-border"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge
                            className={getTypeBadge(result.type)}
                            variant="secondary"
                          >
                            {getTypeLabel(result.type)}
                          </Badge>
                          {result.status && (
                            <span className="text-xs text-muted-foreground">
                              {result.status}
                            </span>
                          )}
                        </div>
                        <p className="font-medium text-sm truncate">
                          {result.title}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {result.subtitle}
                        </p>
                      </div>
                      {result.date && (
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatTanggalWaktuJakarta(result.date)}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </section>
            )}
            {completedSearch?.failed && (
              <p
                role="status"
                className="py-5 text-center text-sm text-muted-foreground"
              >
                Gagal memuat hasil surat dan disposisi.
              </p>
            )}
            {!loading &&
              !completedSearch?.failed &&
              menuResults.length === 0 &&
              results.length === 0 && (
                <div className="text-center py-8 text-muted-foreground">
                  <Search className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>
                    {searchQuery
                      ? `Tidak ada hasil untuk “${searchQuery}”`
                      : hasFilters
                        ? "Tidak ada surat yang sesuai dengan filter."
                        : "Ketik nama menu, judul surat, atau kata dari disposisi."}
                  </p>
                </div>
              )}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
