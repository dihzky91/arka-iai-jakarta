"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { getAttendanceLocationDetail } from "@/server/actions/absensi";

type LocationDetail = Awaited<ReturnType<typeof getAttendanceLocationDetail>>;

function SideLocation({ label, lat, lng, distance }: {
  label: string;
  lat: number | null;
  lng: number | null;
  distance: number | null;
}) {
  return (
    <div className="min-w-0">
      <dt className="font-medium">{label}</dt>
      <dd className="break-words text-muted-foreground">
        {lat !== null && lng !== null ? `${lat}, ${lng}` : "Koordinat tidak tercatat"}
        {distance !== null && <span className="block">{distance} m dari lokasi absensi</span>}
      </dd>
    </div>
  );
}

function DetailContent({ recordId }: { recordId: string }) {
  const [result, setResult] = useState<LocationDetail | "error" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/absensi/${encodeURIComponent(recordId)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Detail lokasi tidak tersedia");
        const { data } = await response.json() as { data: LocationDetail };
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [recordId]);

  if (result === "error") {
    return <p role="alert" className="text-sm">Detail lokasi tidak dapat dimuat.</p>;
  }
  if (!result) {
    return <p role="status" className="text-sm text-muted-foreground">Memuat detail lokasi…</p>;
  }

  return (
    <dl className="grid gap-3 text-sm">
      <SideLocation
        label="Masuk" lat={result.latMasuk} lng={result.lngMasuk} distance={result.jarakMasukMeter}
      />
      <SideLocation
        label="Pulang" lat={result.latPulang} lng={result.lngPulang} distance={result.jarakPulangMeter}
      />
      {result.catatan && (
        <div>
          <dt className="font-medium">Catatan</dt>
          <dd className="whitespace-pre-wrap break-words text-muted-foreground">{result.catatan}</dd>
        </div>
      )}
    </dl>
  );
}

export function AttendanceLocationDetail({ recordId, date }: { recordId: string; date: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">Detail lokasi</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Detail Lokasi Absensi</DialogTitle>
          <DialogDescription>{date}</DialogDescription>
        </DialogHeader>
        {open && <DetailContent key={recordId} recordId={recordId} />}
      </DialogContent>
    </Dialog>
  );
}
