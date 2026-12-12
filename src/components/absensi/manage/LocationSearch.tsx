"use client";

import { useState } from "react";
import { Crosshair, Loader2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tryParseCoordinatesOrGoogleMapsUrl } from "@/lib/location-coords";

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

/**
 * Cari titik lokasi untuk admin. Nominatim publik melarang autocomplete,
 * jadi pencarian hanya berjalan lewat tombol atau Enter.
 */
export function LocationSearch({
  onSelect,
}: {
  onSelect: (lat: number, lng: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  const select = (lat: number, lng: number) => {
    setResults([]);
    onSelect(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
  };

  const handleSearch = async () => {
    const text = query.trim();
    if (!text || searching) return;

    const parsed = tryParseCoordinatesOrGoogleMapsUrl(text);
    if (parsed) {
      select(parsed.lat, parsed.lng);
      return void toast.success("Titik diambil dari koordinat atau link.");
    }
    if (/^https?:\/\//i.test(text)) {
      return void toast.error(
        "Link tidak memuat koordinat. Buka di Google Maps lalu salin koordinat titiknya.",
      );
    }

    setSearching(true);
    setResults([]);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&q=${encodeURIComponent(text)}`,
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as NominatimResult[];
      setResults(data);
      if (data.length === 0) {
        toast.info(
          "Lokasi tidak ditemukan. Coba nama jalan atau gedung, atau tempel koordinat.",
        );
      }
    } catch {
      toast.error("Gagal mencari lokasi. Klik langsung di peta.");
    } finally {
      setSearching(false);
    }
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
      <Label htmlFor="loc-search">Cari alamat atau tempel link Google Maps</Label>
      <div className="flex gap-2">
        <Input
          id="loc-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleSearch();
            }
          }}
          placeholder="Nama gedung, alamat, atau -6.22, 106.85"
        />
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 min-w-11 sm:min-h-9"
          aria-label="Cari lokasi"
          disabled={searching || !query.trim()}
          onClick={() => void handleSearch()}
        >
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </Button>
      </div>
      {results.length > 0 && (
        <ul className="max-h-40 divide-y overflow-y-auto rounded-md border bg-background">
          {results.map((item) => (
            <li key={item.place_id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
                onClick={() => select(Number(item.lat), Number(item.lon))}
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="line-clamp-2">{item.display_name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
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
