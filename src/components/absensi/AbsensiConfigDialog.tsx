"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Crosshair, Loader2, MapPin, Plus, Search, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  addAbsensiLocation,
  deleteAbsensiLocation,
  updateAbsensiConfig,
  type AbsensiConfigData,
  type AbsensiLocationItem,
} from "@/server/actions/absensi-clock";

const OfficeLocationMapPicker = dynamic(
  () =>
    import("./OfficeLocationMapPicker").then(
      (mod) => mod.OfficeLocationMapPicker,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[240px] w-full items-center justify-center rounded-lg border bg-muted/30 text-xs text-muted-foreground">
        Memuat peta interaktif...
      </div>
    ),
  },
);

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

/**
 * Parse koordinat langsung dari link Google Maps atau teks "lat, lng".
 */
function tryParseCoordinatesOrGoogleMapsUrl(
  input: string,
): { lat: number; lng: number } | null {
  const text = input.trim();
  // Format "!3d-6.197!4d106.832" (pin exact di Google Maps URL)
  const bangMatch = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (bangMatch) {
    return { lat: Number(bangMatch[1]), lng: Number(bangMatch[2]) };
  }
  // Format "@-6.197,106.832" atau "q=-6.197,106.832"
  const atMatch = text.match(/(?:@|[?&]q=)(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (atMatch) {
    return { lat: Number(atMatch[1]), lng: Number(atMatch[2]) };
  }
  // Format langsung "-6.1974, 106.8321"
  const rawMatch = text.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
  if (rawMatch) {
    return { lat: Number(rawMatch[1]), lng: Number(rawMatch[2]) };
  }
  return null;
}

export function AbsensiConfigDialog({
  config,
  onSaved,
}: {
  config: AbsensiConfigData;
  onSaved?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const [namaLokasi, setNamaLokasi] = useState(config.namaLokasi);
  const [officeLat, setOfficeLat] = useState(String(config.officeLat));
  const [officeLng, setOfficeLng] = useState(String(config.officeLng));
  const [radiusMeter, setRadiusMeter] = useState(String(config.radiusMeter));
  const [wajibGpsWfo, setWajibGpsWfo] = useState(config.wajibGpsWfo);
  const [weekdayJamMasuk, setWeekdayJamMasuk] = useState(config.weekdayJamMasuk);
  const [weekdayJamPulang, setWeekdayJamPulang] = useState(config.weekdayJamPulang);
  const [weekendJamMasuk, setWeekendJamMasuk] = useState(config.weekendJamMasuk);
  const [weekendJamPulang, setWeekendJamPulang] = useState(config.weekendJamPulang);
  const [toleransi, setToleransi] = useState(
    String(config.toleransiTerlambatMenit),
  );

  // Pencarian alamat / paste link Google Maps
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);

  // Multi-lokasi tambahan (misal: Bekasi)
  const [locations, setLocations] = useState<AbsensiLocationItem[]>(config.locations ?? []);
  const [newLocName, setNewLocName] = useState("");
  const [newLocCoords, setNewLocCoords] = useState("");
  const [newLocRadius, setNewLocRadius] = useState("150");
  const [addingLocation, setAddingLocation] = useState(false);

  const handleAddLocation = async () => {
    const nama = newLocName.trim();
    if (nama.length < 2) {
      toast.error("Nama lokasi minimal 2 karakter.");
      return;
    }
    const parsed = tryParseCoordinatesOrGoogleMapsUrl(newLocCoords);
    if (!parsed) {
      toast.error("Masukkan koordinat (misal: -6.2383, 106.9756) atau link Google Maps yang valid.");
      return;
    }
    const radius = Number(newLocRadius) || 150;
    setAddingLocation(true);
    try {
      const res = await addAbsensiLocation({
        namaLokasi: nama,
        lat: parsed.lat,
        lng: parsed.lng,
        radiusMeter: radius,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLocations((prev) => [...prev, res.location]);
      setNewLocName("");
      setNewLocCoords("");
      setNewLocRadius("150");
      toast.success(`Lokasi "${nama}" berhasil ditambahkan.`);
      onSaved?.();
    } catch {
      toast.error("Gagal menambah lokasi absensi.");
    } finally {
      setAddingLocation(false);
    }
  };

  const handleDeleteLocation = async (id: number, nama: string) => {
    try {
      const res = await deleteAbsensiLocation(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLocations((prev) => prev.filter((item) => item.id !== id));
      toast.success(`Lokasi "${nama}" dihapus.`);
      onSaved?.();
    } catch {
      toast.error("Gagal menghapus lokasi absensi.");
    }
  };

  const handleSearchLocation = async () => {
    const q = searchQuery.trim();
    if (!q) return;

    // 1. Cek jika user paste link Google Maps atau koordinat langsung
    const parsed = tryParseCoordinatesOrGoogleMapsUrl(q);
    if (parsed) {
      setOfficeLat(parsed.lat.toFixed(6));
      setOfficeLng(parsed.lng.toFixed(6));
      setSearchResults([]);
      toast.success("Koordinat berhasil diambil dari link/teks.");
      return;
    }

    // 2. Cari via Nominatim OpenStreetMap (gratis)
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      const data = (await res.json()) as NominatimResult[];
      setSearchResults(data);
      if (data.length === 0) {
        toast.info(
          "Lokasi tidak ditemukan. Coba nama jalan/gedung lebih umum, atau paste link Google Maps.",
        );
      }
    } catch {
      toast.error("Gagal mencari lokasi. Coba klik langsung di peta.");
    } finally {
      setSearching(false);
    }
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Browser tidak mendukung GPS.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOfficeLat(pos.coords.latitude.toFixed(6));
        setOfficeLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success("Koordinat lokasi saat ini berhasil diambil.");
      },
      () => {
        setLocating(false);
        toast.error("Gagal mengambil koordinat GPS. Pastikan izin lokasi aktif.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await updateAbsensiConfig({
        namaLokasi,
        officeLat: Number(officeLat),
        officeLng: Number(officeLng),
        radiusMeter: Number(radiusMeter),
        wajibGpsWfo,
        weekdayJamMasuk,
        weekdayJamPulang,
        weekendJamMasuk,
        weekendJamPulang,
        toleransiTerlambatMenit: Number(toleransi),
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success("Pengaturan lokasi & shift absensi berhasil disimpan.");
      setOpen(false);
      onSaved?.();
    } catch {
      toast.error("Gagal menyimpan pengaturan absensi.");
    } finally {
      setSaving(false);
    }
  };

  const latNum = Number(officeLat);
  const lngNum = Number(officeLng);
  const radiusNum = Number(radiusMeter);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 className="mr-2 h-4 w-4" />
          Pengaturan GPS & Shift
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pengaturan Lokasi Kantor & Shift Absensi</DialogTitle>
          <DialogDescription>
            Cari alamat, paste link Google Maps, atau klik langsung pada peta
            untuk menentukan titik kantor dan radius WFO.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="nama-lokasi">Nama Lokasi Kantor</Label>
            <Input
              id="nama-lokasi"
              value={namaLokasi}
              onChange={(e) => setNamaLokasi(e.target.value)}
            />
          </div>

          {/* Cari Alamat / Paste Link Google Maps */}
          <div className="space-y-2">
            <Label htmlFor="cari-lokasi">
              Cari Alamat atau Paste Link Google Maps
            </Label>
            <div className="flex gap-2">
              <Input
                id="cari-lokasi"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSearchLocation();
                  }
                }}
                placeholder="Ketik alamat/gedung atau paste URL Google Maps..."
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleSearchLocation()}
                disabled={searching}
              >
                {searching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
              </Button>
            </div>

            {searchResults.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-md border bg-background divide-y">
                {searchResults.map((item) => (
                  <button
                    key={item.place_id}
                    type="button"
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
                    onClick={() => {
                      setOfficeLat(Number(item.lat).toFixed(6));
                      setOfficeLng(Number(item.lon).toFixed(6));
                      setSearchResults([]);
                    }}
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="line-clamp-2">{item.display_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Peta Interaktif OpenStreetMap + Radius */}
          {open && (
            <OfficeLocationMapPicker
              lat={Number.isFinite(latNum) ? latNum : -6.2088}
              lng={Number.isFinite(lngNum) ? lngNum : 106.8456}
              radiusMeter={Number.isFinite(radiusNum) ? radiusNum : 150}
              onChange={(lat, lng) => {
                setOfficeLat(lat.toFixed(6));
                setOfficeLng(lng.toFixed(6));
              }}
            />
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="office-lat">Latitude</Label>
              <Input
                id="office-lat"
                type="number"
                step="0.000001"
                value={officeLat}
                onChange={(e) => setOfficeLat(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="office-lng">Longitude</Label>
              <Input
                id="office-lng"
                type="number"
                step="0.000001"
                value={officeLng}
                onChange={(e) => setOfficeLng(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                onClick={handleUseCurrentLocation}
                disabled={locating}
                className="w-full"
              >
                {locating ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Crosshair className="mr-1.5 h-4 w-4" />
                )}
                Lokasi Saya
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="radius-meter">Radius Maksimal (meter)</Label>
              <Input
                id="radius-meter"
                type="number"
                min={20}
                max={5000}
                value={radiusMeter}
                onChange={(e) => setRadiusMeter(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="toleransi">Toleransi Terlambat (menit)</Label>
              <Input
                id="toleransi"
                type="number"
                min={0}
                max={120}
                value={toleransi}
                onChange={(e) => setToleransi(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Wajib dalam radius GPS (WFO)</p>
              <p className="text-xs text-muted-foreground">
                Tolak Clock In/Out WFO jika di luar radius kantor.
              </p>
            </div>
            <Switch checked={wajibGpsWfo} onCheckedChange={setWajibGpsWfo} />
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-primary" />
                Titik Lokasi Tambahan (Multi-Lokasi)
              </p>
              <p className="text-xs text-muted-foreground">
                Tambahkan lokasi kantor/cabang lain (misalnya Bekasi). Karyawan WFO dapat absen jika berada di dalam radius salah satu lokasi aktif.
              </p>
            </div>

            {locations.length > 0 && (
              <div className="space-y-2">
                {locations.map((loc) => (
                  <div
                    key={loc.id}
                    className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{loc.namaLokasi}</p>
                      <p className="text-muted-foreground">
                        {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} &bull; Radius {loc.radiusMeter} m
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive shrink-0"
                      onClick={() => handleDeleteLocation(loc.id, loc.namaLokasi)}
                      aria-label={`Hapus ${loc.namaLokasi}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-[1fr_1.2fr_80px_auto] items-end pt-1">
              <div className="space-y-1">
                <Label htmlFor="new-loc-name" className="text-xs">Nama Lokasi</Label>
                <Input
                  id="new-loc-name"
                  placeholder="cth: Kantor Bekasi"
                  value={newLocName}
                  onChange={(e) => setNewLocName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-loc-coords" className="text-xs">Koordinat / Link Google Maps</Label>
                <Input
                  id="new-loc-coords"
                  placeholder="-6.2383, 106.9756"
                  value={newLocCoords}
                  onChange={(e) => setNewLocCoords(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-loc-radius" className="text-xs">Radius (m)</Label>
                <Input
                  id="new-loc-radius"
                  type="number"
                  min={20}
                  max={5000}
                  value={newLocRadius}
                  onChange={(e) => setNewLocRadius(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                onClick={handleAddLocation}
                disabled={addingLocation}
              >
                {addingLocation ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5 mr-1" />
                )}
                Tambah
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="wd-in">Weekday Masuk</Label>
              <Input
                id="wd-in"
                type="time"
                value={weekdayJamMasuk}
                onChange={(e) => setWeekdayJamMasuk(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wd-out">Weekday Pulang</Label>
              <Input
                id="wd-out"
                type="time"
                value={weekdayJamPulang}
                onChange={(e) => setWeekdayJamPulang(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="we-in">Weekend Masuk</Label>
              <Input
                id="we-in"
                type="time"
                value={weekendJamMasuk}
                onChange={(e) => setWeekendJamMasuk(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="we-out">Weekend Pulang</Label>
              <Input
                id="we-out"
                type="time"
                value={weekendJamPulang}
                onChange={(e) => setWeekendJamPulang(e.target.value)}
              />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Batal
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Simpan Pengaturan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
