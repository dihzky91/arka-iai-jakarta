"use client";

import { useState } from "react";
import { Calendar, Clock, BarChart3 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AbsensiCalendar } from "./AbsensiCalendar";
import { AbsensiStats } from "./AbsensiStats";
import { ClockInOutCard } from "./ClockInOutCard";
import { AbsensiConfigDialog } from "./AbsensiConfigDialog";
import type { TodayClockStatus } from "@/server/actions/absensi-clock";

export function AbsensiManager({
  currentUserId: _currentUserId,
  initialClockStatus,
  canManageConfig = false,
}: {
  currentUserId: string;
  initialClockStatus: TodayClockStatus | null;
  canManageConfig?: boolean;
}) {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="space-y-4">
      <ClockInOutCard
        initialStatus={initialClockStatus}
        onSuccess={() => setRefreshKey((key) => key + 1)}
      />

      {canManageConfig && initialClockStatus && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <AbsensiConfigDialog
            config={initialClockStatus.config}
            onSaved={() => setRefreshKey((key) => key + 1)}
          />
        </div>
      )}

      <Tabs defaultValue="table">
        <TabsList>
          <TabsTrigger value="table">
            <Clock className="mr-2 h-4 w-4" />
            Rekap Harian
          </TabsTrigger>
          <TabsTrigger value="calendar">
            <Calendar className="mr-2 h-4 w-4" />
            Kalender
          </TabsTrigger>
          <TabsTrigger value="stats">
            <BarChart3 className="mr-2 h-4 w-4" />
            Statistik
          </TabsTrigger>
        </TabsList>

        <TabsContent value="table">
          <AbsensiCalendar viewMode="table" refreshKey={refreshKey} />
        </TabsContent>

        <TabsContent value="calendar">
          <AbsensiCalendar viewMode="calendar" refreshKey={refreshKey} />
        </TabsContent>

        <TabsContent value="stats">
          <AbsensiStats refreshKey={refreshKey} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
