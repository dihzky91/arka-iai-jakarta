"use client";

import {
  AlertTriangle,
  Bell,
  CalendarDays,
  ClipboardList,
} from "lucide-react";
import { MetricCard } from "@/components/dashboard/MetricCard";
import { useHasCapability } from "@/components/dashboard/DashboardContext";
import { ProjectsOverviewWidget } from "@/components/dashboard/ProjectsOverviewWidget";
import { TasksOverviewWidget } from "@/components/dashboard/TasksOverviewWidget";
import { MyTasksWidget } from "@/components/dashboard/MyTasksWidget";
import { UpcomingEventsWidget } from "@/components/dashboard/UpcomingEventsWidget";
import type { ProjectCentricData } from "@/server/actions/statistics";

interface ProjectCentricRingkasanProps {
  data: ProjectCentricData;
  userName: string | null;
  visibleKeys?: Set<string>;
}

export function ProjectCentricRingkasan({
  data,
  visibleKeys,
}: ProjectCentricRingkasanProps) {
  const isVisible = (key: string) => (visibleKeys ? visibleKeys.has(key) : true);

  const showProjectsOverview = isVisible("projects_overview");
  const showTasksOverview = isVisible("tasks_overview");
  const showMyTasks = isVisible("my_tasks");
  const showUpcomingEvents = isVisible("upcoming_events");
  const canViewCalendar = useHasCapability(["calendar:view"]);
  const canViewAnnouncements = useHasCapability(["announcement:view"]);

  return (
    <div className="space-y-6">
      {/* Quick Stats Row */}
      {isVisible("quick_stats") && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            compact
            label="Task Terlambat"
            value={String(data.overdueTasks)}
            hint="Pribadi · melewati deadline"
            icon={AlertTriangle}
            tone="red"
          />
          <MetricCard
            compact
            label="Task Saya"
            value={String(data.myOpenTasks)}
            hint="Pribadi · belum selesai"
            href="/projects"
            icon={ClipboardList}
            tone="blue"
          />
          {canViewCalendar && (
            <MetricCard
              compact
              label="Agenda Hari Ini"
              value={String(data.eventsToday)}
              hint="Sesuai akses kalender Anda"
              href="/kalender"
              icon={CalendarDays}
              tone="emerald"
            />
          )}
          {canViewAnnouncements && (
            <MetricCard
              compact
              label="Pengumuman Baru"
              value={String(data.unreadAnnouncements)}
              hint="Belum dibaca / butuh konfirmasi"
              href="/pengumuman"
              icon={Bell}
              tone="amber"
            />
          )}
        </div>
      )}

      {/* Projects Overview + Tasks Overview */}
      {(showProjectsOverview || showTasksOverview) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {showProjectsOverview && (
            <ProjectsOverviewWidget stats={data.projectStats} />
          )}
          {showTasksOverview && <TasksOverviewWidget stats={data.taskStats} />}
        </div>
      )}

      {/* My Tasks + Upcoming Events */}
      {(showMyTasks || showUpcomingEvents) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {showMyTasks && <MyTasksWidget tasks={data.myTasks} />}
          {showUpcomingEvents && (
            <UpcomingEventsWidget events={data.upcomingEvents} />
          )}
        </div>
      )}
    </div>
  );
}
