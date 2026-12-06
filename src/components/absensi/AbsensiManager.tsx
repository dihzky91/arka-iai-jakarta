"use client";

import { useState, useCallback } from "react";
import {
  Calendar,
  Clock,
  BarChart3,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AbsensiCalendar } from "./AbsensiCalendar";
import { AbsensiStats } from "./AbsensiStats";
import { ClockInOutCard } from "./ClockInOutCard";
import { AbsensiConfigDialog } from "./AbsensiConfigDialog";
import { getMonthRangeInJakarta, getTodayIsoInJakarta } from "@/lib/utils";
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
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    try {
      const { start } = getMonthRangeInJakarta();
      const today = getTodayIsoInJakarta();
      const response = await fetch("/api/absensi/sync-dingtalk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tanggalMulai: start, tanggalSelesai: today }),
      });
      const res = (await response.json()) as
        | {
            ok: true;
            data: {
              berhasil: number;
              gagal?: number;
              diperbarui?: number;
              unlinked?: number;
              totalUser: number;
            };
          }
        | { ok: false; error: string };

      if (response.ok && res.ok) {
        toast.success(
          `Sync selesai: ${res.data.berhasil} record dari ${res.data.totalUser} user DingTalk` +
            (res.data.unlinked ? ` (${res.data.unlinked} belum punya akun ARKA)` : ""),
        );
        setRefreshKey((key) => key + 1);
      } else {
        toast.error(res.ok ? "Gagal sync absensi." : res.error);
      }
    } catch {
      toast.error("Gagal sync absensi.");
    } finally {
      setSyncing(false);
    }
  }, []);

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
          <Button
            variant="outline"
            size="sm"
            onClick={handleSync}
            disabled={syncing}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Sync..." : "Sync DingTalk"}
          </Button>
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
