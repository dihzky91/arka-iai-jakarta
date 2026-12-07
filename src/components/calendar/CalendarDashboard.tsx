"use client";

import { useState, useMemo, useCallback } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  isSameDay,
  addMonths,
  subMonths,
  parse,
} from "date-fns";
import { id } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import type { CalendarEvent } from "@/server/db/schema";
import { getProjectCalendarEntries } from "@/server/actions/projects";

interface CalendarDashboardProps {
  initialEvents: CalendarEvent[];
  userId: string | undefined;
}

const eventTypeColors: Record<string, string> = {
  surat_deadline: "bg-blue-500",
  disposisi_deadline: "bg-amber-500",
  rapat: "bg-purple-500",
  reminder: "bg-green-500",
  other: "bg-gray-500",
  ujian: "bg-rose-500",
  ujian_pengawas: "bg-orange-500",
  admin_jaga: "bg-cyan-500",
  project: "bg-indigo-500",
};

const eventTypeLabels: Record<string, string> = {
  surat_deadline: "Deadline Surat",
  disposisi_deadline: "Deadline Disposisi",
  rapat: "Rapat",
  reminder: "Pengingat",
  other: "Lainnya",
  ujian: "Ujian",
  ujian_pengawas: "Pengawas",
  admin_jaga: "Admin Jaga",
  project: "Project",
};

type CalendarDisplayEvent = CalendarEvent & {
  _projectData?: {
    projectId: string;
    milestoneTitle: string | null;
    milestoneDate: string | null;
  };
};

export function CalendarDashboard({
  initialEvents,
  userId,
}: CalendarDashboardProps) {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showProjects, setShowProjects] = useState(false);
  const [onlyMyEvents, setOnlyMyEvents] = useState(false);
  const [projectEntries, setProjectEntries] = useState<
    Array<{
      projectId: string;
      title: string;
      startDate: string | null;
      endDate: string | null;
      milestones: Array<{ title: string; targetDate: string | null }>;
    }>
  >([]);

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startDayOffset = monthStart.getDay(); // 0=Sunday, 1=Monday, etc.
  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth() + 1;

  const toggleProjects = useCallback(async (checked: boolean) => {
    setShowProjects(checked);
    if (checked) {
      try {
        const entries = await getProjectCalendarEntries(
          currentYear,
          currentMonth,
        );
        setProjectEntries(entries);
      } catch {
        setProjectEntries([]);
      }
    } else {
      setProjectEntries([]);
    }
  }, [currentYear, currentMonth]);

  const allEvents: CalendarDisplayEvent[] = useMemo(() => {
    const base = [...initialEvents] as CalendarDisplayEvent[];
    if (showProjects && projectEntries.length > 0) {
      for (const entry of projectEntries) {
        if (entry.startDate) {
          const parsedStart = parse(entry.startDate, "yyyy-MM-dd", new Date());
          const parsedEnd = entry.endDate
            ? parse(entry.endDate, "yyyy-MM-dd", new Date())
            : undefined;
          base.push({
            id: `project-${entry.projectId}`,
            title: `Project: ${entry.title}`,
            description: `Project period: ${entry.startDate} - ${entry.endDate ?? entry.startDate}`,
            eventType: "project" as CalendarEvent["eventType"],
            entitasType: "project",
            entitasId: entry.projectId,
            startDate: parsedStart,
            endDate: parsedEnd ?? null,
            allDay: true,
            userId: userId ?? null,
            isPublic: true,
            createdAt: new Date(),
            updatedAt: new Date(),
            _projectData: {
              projectId: entry.projectId,
              milestoneTitle: null,
              milestoneDate: null,
            },
          } as CalendarDisplayEvent);
        }
        for (const milestone of entry.milestones) {
          if (milestone.targetDate) {
            const parsedMilestone = parse(
              milestone.targetDate,
              "yyyy-MM-dd",
              new Date(),
            );
            base.push({
              id: `milestone-${entry.projectId}-${milestone.title}`,
              title: `🗓 ${milestone.title}`,
              description: `Milestone project: ${entry.title}`,
              eventType: "project" as CalendarEvent["eventType"],
              entitasType: "project_milestone",
              entitasId: entry.projectId,
              startDate: parsedMilestone,
              endDate: null,
              allDay: true,
              userId: userId ?? null,
              isPublic: true,
              createdAt: new Date(),
              updatedAt: new Date(),
              _projectData: {
                projectId: entry.projectId,
                milestoneTitle: milestone.title,
                milestoneDate: milestone.targetDate,
              },
            } as CalendarDisplayEvent);
          }
        }
      }
    }
    if (onlyMyEvents && userId) {
      return base.filter((event) => event.userId === userId);
    }
    return base;
  }, [initialEvents, showProjects, projectEntries, userId, onlyMyEvents]);

  const isMyDutyEvent = useCallback(
    (event: CalendarDisplayEvent) =>
      Boolean(
        userId &&
          event.userId === userId &&
          (event.eventType === "ujian_pengawas" ||
            event.eventType === "admin_jaga"),
      ),
    [userId],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarDisplayEvent[]>();
    allEvents.forEach((event) => {
      const dateKey = format(event.startDate, "yyyy-MM-dd");
      const existing = map.get(dateKey) || [];
      existing.push(event);
      map.set(dateKey, existing);
    });
    return map;
  }, [allEvents]);

  const selectedDateEvents = selectedDate
    ? eventsByDate.get(format(selectedDate, "yyyy-MM-dd")) || []
    : [];

  const getEventsForDate = (date: Date) => {
    return eventsByDate.get(format(date, "yyyy-MM-dd")) || [];
  };

  const weekDays = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

  const nextMonth = () => {
    const next = addMonths(currentDate, 1);
    setCurrentDate(next);
    setProjectEntries([]);
  };
  const prevMonth = () => {
    const prev = subMonths(currentDate, 1);
    setCurrentDate(prev);
    setProjectEntries([]);
  };
  const today = () => {
    setCurrentDate(new Date());
    setSelectedDate(new Date());
    setProjectEntries([]);
  };

  const indicators = (() => {
    const all = Object.entries(eventTypeLabels);
    if (!showProjects) {
      return all.filter(([type]) => type !== "project");
    }
    return all;
  })();

  return (
    <div className="grid gap-6 lg:grid-cols-3 xl:grid-cols-4">
      {/* Calendar Grid */}
      <Card className="lg:col-span-2 xl:col-span-3 rounded-[24px] border border-border/60 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-lg">
            {format(currentDate, "MMMM yyyy", { locale: id })}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            {userId && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="only-my-events"
                  checked={onlyMyEvents}
                  onCheckedChange={(checked) => setOnlyMyEvents(checked === true)}
                />
                <Label
                  htmlFor="only-my-events"
                  className="text-xs text-muted-foreground cursor-pointer"
                >
                  Jadwal Saya
                </Label>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Checkbox
                id="show-projects"
                checked={showProjects}
                onCheckedChange={toggleProjects}
              />
              <Label
                htmlFor="show-projects"
                className="text-xs text-muted-foreground cursor-pointer"
              >
                Tampilkan Project
              </Label>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={prevMonth}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={today}>
                Hari Ini
              </Button>
              <Button variant="ghost" size="icon" onClick={nextMonth}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* Weekday Headers */}
          <div className="mb-4 grid grid-cols-7 gap-2">
            {weekDays.map((day) => (
              <div
                key={day}
                className="py-1 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-2">
            {/* Empty cells for offset */}
            {Array.from({ length: startDayOffset }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[5.5rem]" />
            ))}
            {daysInMonth.map((date, index) => {
              const dateEvents = getEventsForDate(date);
              const hasMyDuty = dateEvents.some(isMyDutyEvent);
              const isSelected =
                selectedDate && isSameDay(date, selectedDate);
              const isCurrentMonth = isSameMonth(date, currentDate);
              const isTodayDate = isToday(date);

              return (
                <button
                  key={index}
                  onClick={() => setSelectedDate(date)}
                  className={`group relative min-h-[5.5rem] rounded-2xl p-2.5 text-left transition-all duration-300 ${
                    isCurrentMonth
                      ? hasMyDuty
                        ? "bg-orange-50/70 hover:bg-orange-100/70 dark:bg-orange-950/25 dark:hover:bg-orange-950/40 hover:shadow-sm"
                        : "bg-card hover:bg-muted/35 hover:shadow-sm"
                      : "bg-transparent text-muted-foreground/50"
                  } ${
                    isSelected
                      ? "ring-2 ring-primary ring-offset-2 bg-muted/40"
                      : hasMyDuty
                        ? "border border-orange-300/80 dark:border-orange-800/70"
                        : "border border-transparent"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold transition-all duration-300 ${
                        isTodayDate 
                          ? "bg-primary text-primary-foreground shadow-md shadow-primary/30"
                          : isCurrentMonth ? "text-foreground" : "text-muted-foreground/60"
                      } ${isSelected && !isTodayDate ? "text-primary bg-primary/10" : ""}`}
                    >
                      {format(date, "d")}
                    </span>
                    {hasMyDuty && (
                      <span className="rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-300">
                        Tugas
                      </span>
                    )}
                  </div>

                  {/* Event Indicators */}
                  {dateEvents.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 px-1">
                      {dateEvents.slice(0, 4).map((event, i) => (
                        <div
                          key={i}
                          className={`h-2 w-2 rounded-full shadow-sm ${
                            eventTypeColors[event.eventType] || "bg-slate-400"
                          }`}
                        />
                      ))}
                      {dateEvents.length > 4 && (
                        <span className="text-[10px] font-medium text-muted-foreground">
                          +{dateEvents.length - 4}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Events List */}
      <Card className="rounded-[24px] border border-border/60 shadow-sm">
        <CardHeader className="border-b border-border/60 bg-muted/25 pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <CalendarIcon className="h-4 w-4" />
            {selectedDate
              ? format(selectedDate, "EEEE, d MMMM yyyy", { locale: id })
              : "Pilih Tanggal"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-96">
            {selectedDate ? (
              selectedDateEvents.length > 0 ? (
                <div className="space-y-4 pr-3 py-2">
                  {selectedDateEvents.map((event) => {
                    const isMine = isMyDutyEvent(event);
                    return (
                    <div
                      key={event.id}
                      className={`group rounded-2xl border p-4 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md ${
                        isMine
                          ? "border-orange-300/80 bg-orange-50/50 hover:border-orange-400 dark:border-orange-800/70 dark:bg-orange-950/20"
                          : "border-border/60 bg-card hover:border-primary/30 hover:bg-muted/35"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="mb-3 flex flex-wrap items-center gap-1.5">
                            <Badge
                              className={`${
                                eventTypeColors[event.eventType] || "bg-slate-500"
                              } text-white border-0 font-medium`}
                            >
                              {eventTypeLabels[event.eventType] ||
                                event.eventType}
                            </Badge>
                            {isMine && (
                              <Badge
                                variant="outline"
                                className="border-orange-400/80 bg-orange-100/80 text-orange-800 dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-300 font-semibold"
                              >
                                Tugas Anda
                              </Badge>
                            )}
                          </div>
                          <h4 className="font-outfit text-base font-semibold text-foreground transition-colors group-hover:text-primary">
                            {event.title}
                          </h4>
                          {event.description && (
                            <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                              {event.description}
                            </p>
                          )}
                          {event._projectData?.milestoneTitle ? (
                            <p className="mt-1 text-xs font-medium text-indigo-600">
                              Milestone: {event._projectData.milestoneTitle}
                            </p>
                          ) : null}
                          {event.entitasType === "project" &&
                          event.entitasId ? (
                            <a
                              href={`/projects/${event.entitasId}`}
                              className="mt-1 inline-block text-xs text-primary hover:underline"
                            >
                              Buka Project →
                            </a>
                          ) : null}
                          <div className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {event.allDay
                              ? "Sepanjang hari"
                              : event.endDate
                                ? `${format(new Date(event.startDate), "HH:mm")} – ${format(new Date(event.endDate), "HH:mm")}`
                                : format(new Date(event.startDate), "HH:mm")}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={CalendarIcon}
                  title="Tidak ada event"
                  description="Tidak ada agenda pada tanggal yang dipilih."
                  className="mx-2 my-4 min-h-40"
                />
              )
            ) : (
              <EmptyState
                icon={CalendarIcon}
                title="Pilih tanggal"
                description="Klik tanggal di kalender untuk melihat agenda."
                className="mx-2 my-4 min-h-40"
              />
            )}
          </ScrollArea>
        </CardContent>
      </Card>

      {/* Legend */}
      <Card className="lg:col-span-3 xl:col-span-4 rounded-[24px] border border-border/60 shadow-sm overflow-hidden">
        <CardContent className="p-4 bg-muted/25">
          <div className="flex flex-wrap gap-4">
            {indicators.map(([type, label]) => (
              <div key={type} className="flex items-center gap-2">
                <div
                  className={`h-3 w-3 rounded-full ${eventTypeColors[type]}`}
                />
                <span className="text-sm text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
