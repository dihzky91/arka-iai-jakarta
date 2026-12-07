"use client";

import { useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  isSameDay,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  parse,
} from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Plus,
  Search,
  X,
  MapPin,
  ExternalLink,
  Pencil,
  Trash2,
  Lock,
  Loader2,
  CalendarDays,
  CalendarRange,
  List,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  getCalendarMonthFeed,
  deleteManualCalendarEvent,
  type CalendarFeedCategory,
  type CalendarFeedItem,
  type CalendarMonthFeedResult,
} from "@/server/actions/calendar";
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_CATEGORY_ORDER,
} from "./calendar-meta";
import { ManualEventDialog } from "./ManualEventDialog";

type CalendarViewMode = "month" | "week" | "agenda";

interface CalendarDashboardProps {
  initialFeed: CalendarMonthFeedResult;
  initialYear: number;
  initialMonth: number;
  userId: string | undefined;
}

const WEEK_DAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function toMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function compareFeedItems(a: CalendarFeedItem, b: CalendarFeedItem): number {
  if (a.category === "hari_libur" && b.category !== "hari_libur") return -1;
  if (b.category === "hari_libur" && a.category !== "hari_libur") return 1;
  if (a.allDay && !b.allDay) return -1;
  if (!a.allDay && b.allDay) return 1;
  if (a.startTime && b.startTime) {
    return a.startTime.localeCompare(b.startTime);
  }
  return a.title.localeCompare(b.title);
}

export function CalendarDashboard({
  initialFeed,
  initialYear,
  initialMonth,
  userId,
}: CalendarDashboardProps) {
  const todayDate = useMemo(() => new Date(), []);
  const [currentDate, setCurrentDate] = useState<Date>(
    () => new Date(initialYear, initialMonth - 1, 1),
  );
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [onlyMyEvents, setOnlyMyEvents] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategories, setActiveCategories] = useState<
    Set<CalendarFeedCategory>
  >(() => new Set(CALENDAR_CATEGORY_ORDER));

  // Client-side month cache: prevents redundant Neon DB queries when navigating back/forth
  const [monthCache, setMonthCache] = useState<
    Record<string, CalendarFeedItem[]>
  >(() => ({
    [initialFeed.monthKey]: initialFeed.items,
  }));
  const inFlightRef = useRef<Set<string>>(new Set());
  const [loadingMonthKey, setLoadingMonthKey] = useState<string | null>(null);

  // Manual Event Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogDefaultDateIso, setDialogDefaultDateIso] = useState(() =>
    format(new Date(), "yyyy-MM-dd"),
  );
  const [editingEvent, setEditingEvent] = useState<CalendarFeedItem | null>(
    null,
  );
  const [deletingEvent, setDeletingEvent] = useState<CalendarFeedItem | null>(
    null,
  );
  const [deletingBusy, setDeletingBusy] = useState(false);

  const ensureMonthLoaded = useCallback(
    async (date: Date) => {
      const key = toMonthKey(date);
      if (monthCache[key] || inFlightRef.current.has(key)) return;

      inFlightRef.current.add(key);
      setLoadingMonthKey(key);
      try {
        const res = await getCalendarMonthFeed(
          date.getFullYear(),
          date.getMonth() + 1,
        );
        setMonthCache((prev) => ({
          ...prev,
          [res.monthKey]: res.items,
        }));
      } catch {
        toast.error("Gagal memuat data kalender bulan ini");
      } finally {
        inFlightRef.current.delete(key);
        setLoadingMonthKey((prev) => (prev === key ? null : prev));
      }
    },
    [monthCache],
  );

  const activeMonthKey = toMonthKey(currentDate);
  const rawMonthItems = useMemo(
    () => monthCache[activeMonthKey] ?? [],
    [monthCache, activeMonthKey],
  );

  // Count events per category in the active month (before category chip filtering, after "Jadwal Saya" & search)
  const baseFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawMonthItems.filter((item) => {
      if (onlyMyEvents && !item.isMine && item.category !== "hari_libur") {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.meta?.personName?.toLowerCase().includes(q) ?? false) ||
        (item.meta?.kelasNama?.toLowerCase().includes(q) ?? false) ||
        (item.meta?.location?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [rawMonthItems, onlyMyEvents, searchQuery]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<CalendarFeedCategory, number>> = {};
    const monthPrefix = activeMonthKey;
    for (const item of baseFilteredItems) {
      // Count items that touch the active month
      const touchesMonth =
        item.startDateIso.startsWith(monthPrefix) ||
        item.endDateIso.startsWith(monthPrefix) ||
        (item.startDateIso <= `${monthPrefix}-01` &&
          item.endDateIso >= `${monthPrefix}-01`);
      if (!touchesMonth) continue;
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [baseFilteredItems, activeMonthKey]);

  const visibleItems = useMemo(
    () => baseFilteredItems.filter((item) => activeCategories.has(item.category)),
    [baseFilteredItems, activeCategories],
  );

  // Grid date boundaries for the active month
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const gridDays = useMemo(
    () => eachDayOfInterval({ start: gridStart, end: gridEnd }),
    [gridStart, gridEnd],
  );
  const gridStartIso = format(gridStart, "yyyy-MM-dd");
  const gridEndIso = format(gridEnd, "yyyy-MM-dd");

  // Map dateIso -> sorted CalendarFeedItem[], expanding multi-day items within the grid window
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarFeedItem[]>();
    for (const item of visibleItems) {
      const clampedStart =
        item.startDateIso < gridStartIso ? gridStartIso : item.startDateIso;
      const clampedEnd =
        item.endDateIso > gridEndIso ? gridEndIso : item.endDateIso;

      if (clampedStart > clampedEnd) continue;

      if (clampedStart === clampedEnd) {
        const list = map.get(clampedStart) ?? [];
        list.push(item);
        map.set(clampedStart, list);
      } else {
        const startD = parse(clampedStart, "yyyy-MM-dd", new Date());
        const endD = parse(clampedEnd, "yyyy-MM-dd", new Date());
        const spanDays = eachDayOfInterval({ start: startD, end: endD });
        for (const d of spanDays) {
          const key = format(d, "yyyy-MM-dd");
          const list = map.get(key) ?? [];
          list.push(item);
          map.set(key, list);
        }
      }
    }

    for (const [, list] of map) {
      list.sort(compareFeedItems);
    }
    return map;
  }, [visibleItems, gridStartIso, gridEndIso]);

  const selectedDateIso = format(selectedDate, "yyyy-MM-dd");
  const selectedDateEvents = useMemo(
    () => eventsByDate.get(selectedDateIso) ?? [],
    [eventsByDate, selectedDateIso],
  );

  // Upcoming 7 days fallback when selectedDate has no events
  const upcomingEvents = useMemo(() => {
    const result: Array<{ dateIso: string; date: Date; items: CalendarFeedItem[] }> =
      [];
    for (let offset = 1; offset <= 7; offset++) {
      const d = addDays(selectedDate, offset);
      const iso = format(d, "yyyy-MM-dd");
      const list = eventsByDate.get(iso);
      if (list && list.length > 0) {
        result.push({ dateIso: iso, date: d, items: list });
      }
    }
    return result;
  }, [selectedDate, eventsByDate]);

  // Week view days (around selectedDate)
  const weekDaysRange = useMemo(() => {
    const ws = startOfWeek(selectedDate, { weekStartsOn: 0 });
    const we = endOfWeek(selectedDate, { weekStartsOn: 0 });
    return eachDayOfInterval({ start: ws, end: we });
  }, [selectedDate]);

  // Agenda view grouped dates (only dates inside current month)
  const agendaDates = useMemo(() => {
    const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
    return days
      .map((date) => {
        const iso = format(date, "yyyy-MM-dd");
        return { date, iso, items: eventsByDate.get(iso) ?? [] };
      })
      .filter((entry) => entry.items.length > 0);
  }, [monthStart, monthEnd, eventsByDate]);

  // Navigation handlers
  const navigateToMonth = useCallback(
    (target: Date) => {
      setCurrentDate(target);
      void ensureMonthLoaded(target);
    },
    [ensureMonthLoaded],
  );

  const handlePrev = () => {
    if (viewMode === "week") {
      const prevW = subWeeks(selectedDate, 1);
      setSelectedDate(prevW);
      if (!isSameMonth(prevW, currentDate)) {
        navigateToMonth(startOfMonth(prevW));
      }
    } else {
      navigateToMonth(subMonths(currentDate, 1));
    }
  };

  const handleNext = () => {
    if (viewMode === "week") {
      const nextW = addWeeks(selectedDate, 1);
      setSelectedDate(nextW);
      if (!isSameMonth(nextW, currentDate)) {
        navigateToMonth(startOfMonth(nextW));
      }
    } else {
      navigateToMonth(addMonths(currentDate, 1));
    }
  };

  const handleToday = () => {
    const now = new Date();
    setSelectedDate(now);
    navigateToMonth(startOfMonth(now));
  };

  const handleSelectDay = (date: Date) => {
    setSelectedDate(date);
    if (!isSameMonth(date, currentDate)) {
      navigateToMonth(startOfMonth(date));
    }
  };

  // Layer filter toggle
  const isAllSelected = activeCategories.size === CALENDAR_CATEGORY_ORDER.length;

  const toggleCategory = (cat: CalendarFeedCategory) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const soloCategory = (cat: CalendarFeedCategory) => {
    setActiveCategories(new Set([cat]));
  };

  const resetCategories = () => {
    setActiveCategories(new Set(CALENDAR_CATEGORY_ORDER));
  };

  // Manual event CRUD handlers (updates local cache directly — 0 extra DB queries)
  const openCreateDialog = (dateIso?: string) => {
    setEditingEvent(null);
    setDialogDefaultDateIso(dateIso ?? selectedDateIso);
    setDialogOpen(true);
  };

  const openEditDialog = (item: CalendarFeedItem) => {
    setEditingEvent(item);
    setDialogDefaultDateIso(item.startDateIso);
    setDialogOpen(true);
  };

  const handleManualEventSaved = (item: CalendarFeedItem, isEdit: boolean) => {
    const targetMonthKey = item.startDateIso.slice(0, 7);
    setMonthCache((prev) => {
      const next = { ...prev };
      // Remove old version from all cached months if editing
      if (isEdit) {
        for (const k of Object.keys(next)) {
          const existing = next[k];
          if (existing) {
            next[k] = existing.filter((x) => x.id !== item.id);
          }
        }
      }
      const targetList = next[targetMonthKey];
      if (targetList) {
        next[targetMonthKey] = [...targetList, item];
      }
      const activeList = next[activeMonthKey];
      if (activeMonthKey !== targetMonthKey && activeList) {
        // Also keep in activeMonthKey if it overlaps the active month grid
        if (item.startDateIso <= gridEndIso && item.endDateIso >= gridStartIso) {
          next[activeMonthKey] = [
            ...activeList.filter((x) => x.id !== item.id),
            item,
          ];
        }
      }
      return next;
    });
  };

  const confirmDeleteEvent = async () => {
    if (!deletingEvent) return;
    setDeletingBusy(true);
    try {
      await deleteManualCalendarEvent(deletingEvent.sourceId);
      const deletedId = deletingEvent.id;
      setMonthCache((prev) => {
        const next: Record<string, CalendarFeedItem[]> = {};
        for (const [k, list] of Object.entries(prev)) {
          next[k] = list.filter((x) => x.id !== deletedId);
        }
        return next;
      });
      toast.success("Agenda berhasil dihapus");
      setDeletingEvent(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menghapus agenda",
      );
    } finally {
      setDeletingBusy(false);
    }
  };

  // Year selector options (±3 years around current)
  const yearOptions = useMemo(() => {
    const base = todayDate.getFullYear();
    return Array.from({ length: 7 }, (_, i) => base - 2 + i);
  }, [todayDate]);

  // Categories to display in filter bar (always show core + any category with events)
  const displayedFilterCategories = useMemo(() => {
    const alwaysShow = new Set<CalendarFeedCategory>([
      "ujian",
      "ujian_pengawas",
      "admin_jaga",
      "kelas_pelatihan",
      "cuti",
      "hari_libur",
      "lembur",
      "penugasan",
      "project",
      "disposisi_deadline",
      "rapat",
    ]);
    return CALENDAR_CATEGORY_ORDER.filter(
      (cat) => alwaysShow.has(cat) || (categoryCounts[cat] ?? 0) > 0,
    );
  }, [categoryCounts]);

  // Group selectedDateEvents by category when there are > 4 events
  const groupedSelectedEvents = useMemo(() => {
    if (selectedDateEvents.length <= 4) return null;
    const map = new Map<CalendarFeedCategory, CalendarFeedItem[]>();
    for (const item of selectedDateEvents) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [selectedDateEvents]);

  const renderEventCard = (item: CalendarFeedItem) => {
    const meta = CALENDAR_CATEGORY_META[item.category];
    const isMultiDay = item.startDateIso !== item.endDateIso;
    const timeLabel = item.allDay
      ? isMultiDay
        ? `${format(parse(item.startDateIso, "yyyy-MM-dd", new Date()), "d MMM", { locale: idLocale })} – ${format(parse(item.endDateIso, "yyyy-MM-dd", new Date()), "d MMM", { locale: idLocale })}`
        : "Sepanjang hari"
      : item.startTime && item.endTime
        ? `${item.startTime} – ${item.endTime} WIB`
        : item.startTime
          ? `${item.startTime} WIB`
          : "Sepanjang hari";

    return (
      <div
        key={item.id}
        className={`group rounded-2xl border border-l-4 ${meta.borderAccentClass} p-3.5 shadow-xs transition-all duration-200 hover:shadow-sm ${
          item.isMyDuty
            ? "border-orange-300/80 bg-orange-50/50 dark:border-orange-800/70 dark:bg-orange-950/20"
            : "border-border/60 bg-card hover:bg-muted/25"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <Badge
                className={`${meta.badgeClass} border-0 text-[11px] font-medium px-2 py-0.5`}
              >
                {meta.shortLabel}
              </Badge>
              {item.isMyDuty && (
                <Badge
                  variant="outline"
                  className="border-orange-400/80 bg-orange-100/80 text-orange-800 dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-300 text-[11px] font-semibold"
                >
                  Tugas Anda
                </Badge>
              )}
              {item.meta?.badgeText && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {item.meta.badgeText}
                </Badge>
              )}
              {item.meta?.statusLabel && (
                <Badge variant="outline" className="text-[11px] font-normal">
                  {item.meta.statusLabel}
                </Badge>
              )}
              {meta.scoped && (
                <span
                  title="Terbatas: hanya terlihat oleh pegawai terkait, atasan/PIC, dan HR"
                  className="inline-flex items-center text-muted-foreground"
                >
                  <Lock className="h-3 w-3" />
                </span>
              )}
            </div>

            <h4 className="text-sm font-semibold leading-snug text-foreground">
              {item.title}
            </h4>

            {item.description && (
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 shrink-0" />
                {timeLabel}
              </span>
              {item.meta?.location && (
                <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">{item.meta.location}</span>
                </span>
              )}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2">
              {item.href ? (
                <Link
                  href={item.href}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Lihat Detail
                  <ExternalLink className="h-3 w-3" />
                </Link>
              ) : (
                <span />
              )}

              {item.canEdit && (
                <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => openEditDialog(item)}
                    title="Edit agenda"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    onClick={() => setDeletingEvent(item)}
                    title="Hapus agenda"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar Card: Search, View Switcher, Jadwal Saya, Add Event */}
      <Card className="rounded-[24px] border border-border/60 shadow-sm">
        <CardContent className="p-4 space-y-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Left: Month/Year Picker + Prev/Today/Next */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Select
                  value={String(currentDate.getMonth())}
                  onValueChange={(v) => {
                    const next = new Date(currentDate.getFullYear(), Number(v), 1);
                    navigateToMonth(next);
                  }}
                >
                  <SelectTrigger className="h-9 w-[132px] rounded-xl font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTH_NAMES.map((name, idx) => (
                      <SelectItem key={name} value={String(idx)}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={String(currentDate.getFullYear())}
                  onValueChange={(v) => {
                    const next = new Date(Number(v), currentDate.getMonth(), 1);
                    navigateToMonth(next);
                  }}
                >
                  <SelectTrigger className="h-9 w-[90px] rounded-xl font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {yearOptions.map((yr) => (
                      <SelectItem key={yr} value={String(yr)}>
                        {yr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 rounded-xl"
                  onClick={handlePrev}
                  title={viewMode === "week" ? "Minggu sebelumnya" : "Bulan sebelumnya"}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-xl px-3"
                  onClick={handleToday}
                >
                  Hari Ini
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 rounded-xl"
                  onClick={handleNext}
                  title={viewMode === "week" ? "Minggu berikutnya" : "Bulan berikutnya"}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              {loadingMonthKey && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Memuat...
                </span>
              )}
            </div>

            {/* Right: Search + View Mode + Jadwal Saya + Tambah Agenda */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Cari jadwal, nama, kelas..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 rounded-xl pl-8 pr-8 text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* View Mode Segmented Control */}
              <div className="inline-flex items-center rounded-xl border border-border/60 bg-muted/40 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("month")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    viewMode === "month"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  Bulan
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("week")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    viewMode === "week"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  Minggu
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("agenda")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    viewMode === "agenda"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  Agenda
                </button>
              </div>

              {userId && (
                <Button
                  type="button"
                  variant={onlyMyEvents ? "default" : "outline"}
                  size="sm"
                  className="h-9 rounded-xl gap-1.5 text-xs"
                  onClick={() => setOnlyMyEvents((v) => !v)}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  Jadwal Saya
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                className="h-9 rounded-xl gap-1.5 text-xs"
                onClick={() => openCreateDialog()}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Agenda
              </Button>
            </div>
          </div>

          {/* Interactive Layer Filter Chips */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-3">
            <button
              type="button"
              onClick={resetCategories}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                isAllSelected
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border/60 bg-background text-muted-foreground hover:bg-muted/50"
              }`}
            >
              Semua
            </button>

            {displayedFilterCategories.map((cat) => {
              const meta = CALENDAR_CATEGORY_META[cat];
              const isActive = activeCategories.has(cat);
              const count = categoryCounts[cat] ?? 0;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  onDoubleClick={() => soloCategory(cat)}
                  title={
                    meta.scoped
                      ? `${meta.label} (terbatas: Anda, atasan/PIC, & HR). Klik untuk toggle, klik 2x untuk fokus.`
                      : `${meta.label}. Klik untuk toggle, klik 2x untuk fokus.`
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                    isActive
                      ? "border-border bg-card text-foreground shadow-2xs hover:bg-muted/40"
                      : "border-transparent bg-muted/40 text-muted-foreground/60 line-through hover:bg-muted/70"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${meta.dotClass} ${
                      isActive ? "opacity-100" : "opacity-35"
                    }`}
                  />
                  <span>{meta.shortLabel}</span>
                  {meta.scoped && <Lock className="h-2.5 w-2.5 opacity-60" />}
                  {count > 0 && (
                    <span
                      className={`ml-0.5 rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        isActive
                          ? "bg-muted text-foreground/80"
                          : "bg-muted/60 text-muted-foreground/60"
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Main Content Grid: Calendar View + Side Agenda Panel */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Main View Area */}
        <Card className="lg:col-span-8 xl:col-span-9 rounded-[24px] border border-border/60 shadow-sm overflow-hidden">
          {viewMode === "month" && (
            <CardContent className="p-3 sm:p-4">
              {/* Weekday Headers */}
              <div className="mb-2 grid grid-cols-7 gap-1 sm:gap-1.5">
                {WEEK_DAYS.map((day, idx) => {
                  const isWeekend = idx === 0 || idx === 6;
                  return (
                    <div
                      key={day}
                      className={`py-1.5 text-center text-[11px] font-semibold uppercase tracking-wider ${
                        isWeekend
                          ? "text-rose-600/80 dark:text-rose-400/80"
                          : "text-muted-foreground"
                      }`}
                    >
                      {day}
                    </div>
                  );
                })}
              </div>

              {/* Month Grid Cells */}
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {gridDays.map((date) => {
                  const iso = format(date, "yyyy-MM-dd");
                  const dateEvents = eventsByDate.get(iso) ?? [];
                  const hasMyDuty = dateEvents.some((e) => e.isMyDuty);
                  const hasHoliday = dateEvents.some(
                    (e) => e.category === "hari_libur",
                  );
                  const isSelected = isSameDay(date, selectedDate);
                  const isCurrentMonth = isSameMonth(date, currentDate);
                  const isTodayDate = isToday(date);
                  const dayOfWeek = date.getDay();
                  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

                  return (
                    <div
                      key={iso}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectDay(date)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectDay(date);
                        }
                      }}
                      className={`group relative flex min-h-[4.75rem] sm:min-h-[7.25rem] flex-col rounded-xl sm:rounded-2xl border p-1.5 sm:p-2 text-left transition-all duration-150 cursor-pointer ${
                        !isCurrentMonth
                          ? "border-border/30 bg-muted/20 text-muted-foreground/45"
                          : hasHoliday
                            ? "border-red-200/80 bg-red-50/40 hover:bg-red-50/70 dark:border-red-900/50 dark:bg-red-950/20"
                            : hasMyDuty
                              ? "border-orange-300/80 bg-orange-50/55 hover:bg-orange-100/55 dark:border-orange-800/70 dark:bg-orange-950/25"
                              : isWeekend
                                ? "border-border/50 bg-muted/25 hover:bg-muted/45"
                                : "border-border/50 bg-card hover:bg-muted/30"
                      } ${
                        isSelected
                          ? "ring-2 ring-primary ring-offset-1 border-primary/40"
                          : ""
                      }`}
                    >
                      {/* Cell Header: Day number + Duty badge + Quick add */}
                      <div className="flex w-full items-center justify-between gap-1">
                        <span
                          className={`flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs sm:text-sm font-semibold transition-colors ${
                            isTodayDate
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/30"
                              : !isCurrentMonth
                                ? "text-muted-foreground/45"
                                : hasHoliday || dayOfWeek === 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-foreground"
                          } ${isSelected && !isTodayDate ? "bg-primary/12 text-primary" : ""}`}
                        >
                          {format(date, "d")}
                        </span>

                        <div className="flex items-center gap-1">
                          {hasMyDuty && (
                            <span className="hidden sm:inline-block rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                              Tugas
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDate(date);
                              openCreateDialog(iso);
                            }}
                            title={`Tambah agenda pada ${format(date, "d MMM", { locale: idLocale })}`}
                            className="hidden sm:inline-flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-primary/10 hover:text-primary group-hover:opacity-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Desktop: Event Pills (up to 3 + overflow) */}
                      {dateEvents.length > 0 && (
                        <>
                          <div className="mt-1.5 hidden sm:flex flex-col gap-1 overflow-hidden">
                            {dateEvents.slice(0, 3).map((ev) => {
                              const meta = CALENDAR_CATEGORY_META[ev.category];
                              return (
                                <div
                                  key={ev.id}
                                  title={`${ev.startTime ? `${ev.startTime} ` : ""}${ev.title}`}
                                  className={`flex items-center gap-1 truncate rounded-md border px-1.5 py-0.5 text-[11px] leading-tight font-medium ${meta.pillClass}`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
                                  />
                                  {ev.startTime && (
                                    <span className="shrink-0 text-[10px] opacity-80">
                                      {ev.startTime}
                                    </span>
                                  )}
                                  <span className="truncate">{ev.title}</span>
                                </div>
                              );
                            })}
                            {dateEvents.length > 3 && (
                              <span className="px-1 text-[10px] font-semibold text-muted-foreground">
                                +{dateEvents.length - 3} lainnya
                              </span>
                            )}
                          </div>

                          {/* Mobile: Compact Colored Dots */}
                          <div className="mt-1.5 flex sm:hidden flex-wrap gap-1 px-0.5">
                            {dateEvents.slice(0, 4).map((ev) => (
                              <span
                                key={ev.id}
                                className={`h-1.5 w-1.5 rounded-full ${
                                  CALENDAR_CATEGORY_META[ev.category].dotClass
                                }`}
                              />
                            ))}
                            {dateEvents.length > 4 && (
                              <span className="text-[9px] font-medium text-muted-foreground">
                                +{dateEvents.length - 4}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          )}

          {viewMode === "week" && (
            <CardContent className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold text-foreground">
                  {weekDaysRange[0] && weekDaysRange[6]
                    ? `${format(weekDaysRange[0], "d MMM", { locale: idLocale })} – ${format(weekDaysRange[6], "d MMM yyyy", { locale: idLocale })}`
                    : format(selectedDate, "MMMM yyyy", { locale: idLocale })}
                </p>
                <span className="text-xs text-muted-foreground">
                  Klik hari atau kartu untuk detail di panel kanan
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
                {weekDaysRange.map((date) => {
                  const iso = format(date, "yyyy-MM-dd");
                  const items = eventsByDate.get(iso) ?? [];
                  const allDayItems = items.filter((e) => e.allDay);
                  const timedItems = items.filter((e) => !e.allDay);
                  const isSelected = isSameDay(date, selectedDate);
                  const isTodayDate = isToday(date);

                  return (
                    <div
                      key={iso}
                      onClick={() => handleSelectDay(date)}
                      className={`flex min-h-[26rem] flex-col rounded-2xl border p-2.5 transition-all cursor-pointer ${
                        isSelected
                          ? "border-primary/50 bg-primary/[0.03] ring-1 ring-primary/40"
                          : "border-border/60 bg-card hover:bg-muted/25"
                      }`}
                    >
                      <div className="mb-2.5 flex items-center justify-between border-b border-border/50 pb-2">
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                            {format(date, "EEE", { locale: idLocale })}
                          </div>
                          <div
                            className={`mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${
                              isTodayDate
                                ? "bg-primary text-primary-foreground"
                                : "text-foreground"
                            }`}
                          >
                            {format(date, "d")}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDate(date);
                            openCreateDialog(iso);
                          }}
                          className="h-6 w-6 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"
                          title="Tambah agenda"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* All-day strip */}
                      {allDayItems.length > 0 && (
                        <div className="mb-2 space-y-1 border-b border-dashed border-border/60 pb-2">
                          {allDayItems.map((ev) => {
                            const meta = CALENDAR_CATEGORY_META[ev.category];
                            return (
                              <div
                                key={ev.id}
                                className={`truncate rounded-md border px-1.5 py-1 text-[11px] font-medium ${meta.pillClass}`}
                                title={ev.title}
                              >
                                {ev.title}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Timed events */}
                      <div className="flex-1 space-y-1.5">
                        {timedItems.map((ev) => {
                          const meta = CALENDAR_CATEGORY_META[ev.category];
                          return (
                            <div
                              key={ev.id}
                              className={`rounded-xl border border-l-4 ${meta.borderAccentClass} border-border/60 bg-background p-2 text-xs shadow-2xs`}
                            >
                              <div className="text-[10px] font-semibold text-muted-foreground">
                                {ev.startTime}
                                {ev.endTime ? ` – ${ev.endTime}` : ""}
                              </div>
                              <div className="mt-0.5 line-clamp-2 font-medium text-foreground leading-snug">
                                {ev.title}
                              </div>
                            </div>
                          );
                        })}

                        {items.length === 0 && (
                          <p className="py-6 text-center text-[11px] text-muted-foreground/60">
                            Kosong
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          )}

          {viewMode === "agenda" && (
            <CardContent className="p-4">
              <ScrollArea className="h-[36rem] pr-3">
                {agendaDates.length > 0 ? (
                  <div className="space-y-5">
                    {agendaDates.map(({ date, iso, items }) => {
                      const isTodayDate = isToday(date);
                      return (
                        <div key={iso} className="flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            onClick={() => handleSelectDay(date)}
                            className={`flex sm:w-32 shrink-0 items-center sm:flex-col sm:items-start gap-2 sm:gap-0.5 rounded-xl p-2 text-left transition-colors hover:bg-muted/50 ${
                              isSameDay(date, selectedDate) ? "bg-primary/10" : ""
                            }`}
                          >
                            <span
                              className={`text-xs font-semibold uppercase ${
                                isTodayDate ? "text-primary" : "text-muted-foreground"
                              }`}
                            >
                              {format(date, "EEEE", { locale: idLocale })}
                            </span>
                            <span className="text-base font-bold text-foreground">
                              {format(date, "d MMM", { locale: idLocale })}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {items.length} agenda
                            </span>
                          </button>

                          <div className="flex-1 space-y-2.5">
                            {items.map((item) => renderEventCard(item))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon={CalendarIcon}
                    title="Tidak ada agenda di bulan ini"
                    description="Coba ubah filter kategori, kata kunci pencarian, atau tambahkan agenda baru."
                    className="my-10"
                  />
                )}
              </ScrollArea>
            </CardContent>
          )}
        </Card>

        {/* Side Panel: Selected Date Agenda + Upcoming Fallback */}
        <Card className="lg:col-span-4 xl:col-span-3 rounded-[24px] border border-border/60 shadow-sm flex flex-col overflow-hidden">
          <CardHeader className="border-b border-border/60 bg-muted/25 pb-3.5 pt-4 px-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarIcon className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">
                    {format(selectedDate, "EEEE, d MMM yyyy", {
                      locale: idLocale,
                    })}
                  </span>
                </CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {selectedDateEvents.length > 0
                    ? `${selectedDateEvents.length} agenda terjadwal`
                    : "Tidak ada agenda di tanggal ini"}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 shrink-0 rounded-xl"
                onClick={() => openCreateDialog(selectedDateIso)}
                title="Tambah agenda di tanggal ini"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-0 flex-1">
            <ScrollArea className="h-[34rem] px-4 py-3">
              {selectedDateEvents.length > 0 ? (
                groupedSelectedEvents ? (
                  <div className="space-y-4">
                    {groupedSelectedEvents.map(([cat, list]) => {
                      const meta = CALENDAR_CATEGORY_META[cat];
                      return (
                        <div key={cat} className="space-y-2">
                          <div className="flex items-center gap-2 px-0.5">
                            <span
                              className={`h-2 w-2 rounded-full ${meta.dotClass}`}
                            />
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              {meta.label} ({list.length})
                            </span>
                          </div>
                          <div className="space-y-2.5">
                            {list.map((item) => renderEventCard(item))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDateEvents.map((item) => renderEventCard(item))}
                  </div>
                )
              ) : (
                <div className="space-y-5">
                  <EmptyState
                    icon={CalendarIcon}
                    title="Tanggal ini kosong"
                    description="Belum ada agenda pada tanggal yang dipilih."
                    className="min-h-32 py-6"
                  />

                  {upcomingEvents.length > 0 && (
                    <div className="space-y-2.5 border-t border-border/60 pt-4">
                      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                        Mendatang (7 Hari ke Depan)
                      </div>
                      <div className="space-y-2">
                        {upcomingEvents.slice(0, 5).map(({ date, dateIso, items }) => (
                          <button
                            key={dateIso}
                            type="button"
                            onClick={() => handleSelectDay(date)}
                            className="w-full rounded-xl border border-border/60 bg-muted/20 p-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/40"
                          >
                            <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                              <span>
                                {format(date, "EEEE, d MMM", {
                                  locale: idLocale,
                                })}
                              </span>
                              <Badge variant="secondary" className="text-[10px]">
                                {items.length}
                              </Badge>
                            </div>
                            <p className="mt-1 truncate text-xs text-muted-foreground">
                              {items[0]?.title}
                              {items.length > 1
                                ? ` +${items.length - 1} lainnya`
                                : ""}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      {/* Create / Edit Manual Event Dialog */}
      <ManualEventDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        defaultDateIso={dialogDefaultDateIso}
        editingEvent={editingEvent}
        onSaved={handleManualEventSaved}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deletingEvent)}
        onOpenChange={(open) => {
          if (!open) setDeletingEvent(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Agenda?</AlertDialogTitle>
            <AlertDialogDescription>
              Agenda &ldquo;{deletingEvent?.title}&rdquo; akan dihapus permanen
              dari kalender.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingBusy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteEvent}
              disabled={deletingBusy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
