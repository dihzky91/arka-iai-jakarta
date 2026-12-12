"use client";

import { useId, useState } from "react";
import { Crosshair, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tryParseCoordinatesOrGoogleMapsUrl } from "@/lib/location-coords";

export function LocationSearch({
  onSelect,
}: {
  onSelect: (lat: number, lng: number) => void;
}) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [locating, setLocating] = useState(false);

  const select = (lat: number, lng: number) => {
    onSelect(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
  };

  const applyCoordinates = () => {
    if (!query.trim()) return;
    const parsed = tryParseCoordinatesOrGoogleMapsUrl(query);
    if (!parsed) {
      toast.error("Masukkan koordinat atau link Google Maps yang memuat koordinat.");
      return;
    }
    select(parsed.lat, parsed.lng);
    toast.success("Titik diambil dari koordinat atau link.");
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      return void toast.error("Browser tidak mendukung GPS.");
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        select(coords.latitude, coords.longitude);
        toast.success(
          `Titik diambil dari GPS (akurasi ±${Math.round(coords.accuracy)} m). Periksa pin di peta.`,
        );
      },
      () => {
        setLocating(false);
        toast.error("Gagal mengambil lokasi. Pastikan izin lokasi aktif.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>Koordinat atau link Google Maps</Label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              applyCoordinates();
            }
          }}
          placeholder="-6.22, 106.85"
        />
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 min-w-11 sm:min-h-9"
          disabled={!query.trim()}
          onClick={applyCoordinates}
        >
          Terapkan
        </Button>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11 sm:min-h-9"
        disabled={locating}
        onClick={handleUseCurrentLocation}
      >
        {locating ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Crosshair className="h-4 w-4" />
        )}
        Gunakan lokasi saya
      </Button>
    </div>
  );
}
