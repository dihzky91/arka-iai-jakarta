"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Fingerprint,
  Laptop,
  Loader2,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface PasskeyItem {
  id: string;
  name?: string | null;
  deviceType?: string | null;
  backedUp?: boolean;
  createdAt?: string | Date | null;
}

function detectDefaultDeviceName(): string {
  if (typeof navigator === "undefined") return "Perangkat Ini";
  const ua = navigator.userAgent;

  let os = "Perangkat";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "Mac";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";

  return browser ? `${os} (${browser})` : os;
}

function formatCreatedAt(value?: string | Date | null): string {
  if (!value) return "Baru ditambahkan";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Terdaftar";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function mapPasskeyErrorMessage(rawMessage?: string, rawCode?: string): string {
  const code = (rawCode ?? "").toUpperCase();
  const msg = (rawMessage ?? "").toLowerCase();

  if (
    code.includes("CANCELLED") ||
    msg.includes("cancel") ||
    msg.includes("notallowederror") ||
    msg.includes("abort")
  ) {
    return "Pendaftaran sidik jari / passkey dibatalkan.";
  }
  if (
    code.includes("PREVIOUSLY_REGISTERED") ||
    msg.includes("previously registered") ||
    msg.includes("invalidstateerror")
  ) {
    return "Perangkat ini sudah terdaftar untuk akun Anda.";
  }
  if (
    code.includes("FRESH") ||
    msg.includes("fresh session") ||
    msg.includes("session is not fresh")
  ) {
    return "Sesi login Anda sudah terlalu lama. Silakan keluar lalu masuk kembali sebelum mendaftarkan sidik jari.";
  }
  return rawMessage || "Gagal mendaftarkan sidik jari / passkey.";
}

export function PasskeyManagementCard() {
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState("");
  const [isSupported, setIsSupported] = useState(true);

  const fetchPasskeys = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await authClient.passkey.listUserPasskeys();
      if (res.error) {
        setPasskeys([]);
      } else {
        setPasskeys(Array.isArray(res.data) ? (res.data as PasskeyItem[]) : []);
      }
    } catch {
      setPasskeys([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    setDeviceName(detectDefaultDeviceName());
    const supported =
      typeof window !== "undefined" &&
      typeof window.PublicKeyCredential !== "undefined" &&
      window.isSecureContext;
    setIsSupported(supported);
    void fetchPasskeys();
  }, [fetchPasskeys]);

  async function handleAddPasskey(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupported) {
      toast.error("Browser atau koneksi saat ini tidak mendukung login sidik jari / Passkey.");
      return;
    }

    setAdding(true);
    try {
      const label = deviceName.trim() || detectDefaultDeviceName();
      const res = await authClient.passkey.addPasskey({
        name: label,
      });

      if (res?.error) {
        const errCode = "code" in res.error ? res.error.code : undefined;
        toast.error(mapPasskeyErrorMessage(res.error.message, errCode));
        return;
      }

      toast.success("Login sidik jari / Passkey berhasil diaktifkan untuk perangkat ini.");
      setDeviceName(detectDefaultDeviceName());
      await fetchPasskeys();
    } catch (err) {
      const msg = err instanceof Error ? err.message : undefined;
      toast.error(mapPasskeyErrorMessage(msg));
    } finally {
      setAdding(false);
    }
  }

  async function handleDeletePasskey(id: string) {
    setDeletingId(id);
    try {
      const res = await authClient.passkey.deletePasskey({ id });
      if (res?.error) {
        toast.error(res.error.message || "Gagal menghapus perangkat passkey.");
        return;
      }
      setPasskeys((prev) => prev.filter((item) => item.id !== id));
      toast.success("Perangkat passkey berhasil dihapus.");
    } catch {
      toast.error("Gagal menghapus perangkat passkey.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Fingerprint className="h-5 w-5" />
          </div>
          <div>
            <CardTitle>Login Sidik Jari & Biometrik (Passkey)</CardTitle>
            <CardDescription>
              Masuk lebih cepat menggunakan sidik jari, Face ID, atau Windows Hello. Login email & kata sandi tetap aktif sebagai cadangan.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {!isSupported ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Browser atau koneksi saat ini belum mendukung Passkey. Pastikan Anda mengakses ARKA lewat <strong>HTTPS</strong> di browser modern (Chrome, Edge, Safari, atau Firefox).
            </p>
          </div>
        ) : (
          <form onSubmit={handleAddPasskey} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="passkey-device-name">Nama Perangkat</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="passkey-device-name"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Contoh: HP Android Pribadi / Laptop Kantor"
                  maxLength={80}
                  disabled={adding}
                  className="flex-1"
                />
                <Button type="submit" disabled={adding} className="w-full sm:w-auto">
                  {adding ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="mr-2 h-4 w-4" />
                  )}
                  Aktifkan Sidik Jari
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Anda dapat mendaftarkan lebih dari satu perangkat (mis. HP Android dan laptop kantor).
              </p>
            </div>
          </form>
        )}

        {/* Daftar perangkat terdaftar */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">
              Perangkat Terdaftar ({passkeys.length})
            </p>
          </div>

          {loadingList ? (
            <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Memuat daftar perangkat...
            </div>
          ) : passkeys.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-4 text-center text-xs text-muted-foreground">
              Belum ada perangkat sidik jari / passkey yang terdaftar.
            </div>
          ) : (
            <ul className="space-y-2">
              {passkeys.map((item) => {
                const label = item.name?.trim() || "Perangkat Biometrik";
                const isMobile = /android|iphone|ipad|hp|ponsel|mobile/i.test(label);
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        {isMobile ? (
                          <Smartphone className="h-4 w-4" />
                        ) : (
                          <Laptop className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-medium text-foreground">
                            {label}
                          </p>
                          {item.backedUp ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                              <ShieldCheck className="h-3 w-3" />
                              Tersinkron
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Ditambahkan {formatCreatedAt(item.createdAt)}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={deletingId === item.id}
                      onClick={() => handleDeletePasskey(item.id)}
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Hapus ${label}`}
                      title="Hapus perangkat"
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
