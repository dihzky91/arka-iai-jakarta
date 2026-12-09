"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import {
  AlertTriangle,
  BellRing,
  Check,
  Laptop,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { formatFullJakartaDateTime } from "@/lib/notifications";
import {
  clearLocalPushBindingAndNotifications,
  detectPushBrowserCapability,
  getActiveBrowserPushSubscription,
  getLocalPushBinding,
  PUSH_SUBSCRIPTION_CHANGED_EVENT,
  subscribeBrowserPush,
  syncLocalPushBinding,
  unsubscribeBrowserPush,
  type BrowserPushCapability,
} from "@/lib/pwa-push";
import {
  listMyPushDevices,
  registerMyPushDevice,
  revokeMyPushDevice,
  updateMyPushDeviceLabel,
  type MyPushDeviceItem,
  type MyPushDevicesOverview,
} from "@/server/actions/pushSubscriptions";

interface PushDevicesCardProps {
  initial: MyPushDevicesOverview;
}

type CurrentDeviceUiStatus =
  | "service_unavailable"
  | "unsupported"
  | "home_screen_required"
  | "permission_denied"
  | "active"
  | "reconnect_required"
  | "inactive";

const STATUS_BADGE_MAP: Record<
  CurrentDeviceUiStatus,
  {
    label: string;
    variant: "success" | "warning" | "destructive" | "secondary" | "outline";
    description: string;
  }
> = {
  service_unavailable: {
    label: "Layanan sementara tidak tersedia",
    variant: "secondary",
    description:
      "Web Push belum aktif pada akun atau lingkungan ini. Notifikasi In-App tetap tersedia.",
  },
  unsupported: {
    label: "Browser tidak mendukung",
    variant: "secondary",
    description:
      "Browser atau konteks koneksi ini tidak mendukung Web Push (memerlukan HTTPS dan browser yang kompatibel).",
  },
  home_screen_required: {
    label: "Pasang ARKA di Layar Utama",
    variant: "warning",
    description:
      "Pada iOS/iPadOS, pasang ARKA ke Layar Utama (Add to Home Screen) lalu buka dari ikon aplikasi untuk mengaktifkan Web Push.",
  },
  permission_denied: {
    label: "Izin diblokir",
    variant: "destructive",
    description:
      "Izin notifikasi browser diblokir. Ubah pengaturan izin notifikasi untuk situs ARKA di browser Anda, lalu muat ulang.",
  },
  active: {
    label: "Aktif",
    variant: "success",
    description:
      "Perangkat ini terhubung ke sesi Anda. Teks notifikasi di layar terkunci selalu generik untuk menjaga privasi.",
  },
  reconnect_required: {
    label: "Hubungkan kembali",
    variant: "warning",
    description:
      "Sesi atau langganan browser perangkat ini telah berubah. Klik tombol di bawah untuk menghubungkan ulang.",
  },
  inactive: {
    label: "Belum aktif",
    variant: "outline",
    description:
      "Aktifkan Web Push pada perangkat ini untuk menerima notifikasi secara langsung.",
  },
};

export function PushDevicesCard({ initial }: PushDevicesCardProps) {
  const [overview, setOverview] = useState<MyPushDevicesOverview>(initial);
  const [capability, setCapability] = useState<BrowserPushCapability | null>(
    null,
  );
  const [localBindingId, setLocalBindingId] = useState<string | null>(null);
  const [hasBrowserSub, setHasBrowserSub] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isActivating, setIsActivating] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const [revokeTarget, setRevokeTarget] = useState<MyPushDeviceItem | null>(
    null,
  );
  const [isRevoking, setIsRevoking] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [isSavingLabel, setIsSavingLabel] = useState(false);

  const inspectLocalState = useCallback(async () => {
    const detected = detectPushBrowserCapability();
    setCapability(detected);
    const local = await getLocalPushBinding();
    setLocalBindingId(local?.bindingId ?? null);
    if (detected.supported) {
      const sub = await getActiveBrowserPushSubscription();
      setHasBrowserSub(Boolean(sub));
    } else {
      setHasBrowserSub(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const fresh = await listMyPushDevices();
      setOverview(fresh);
    } catch {
      // Abaikan jika gagal sementara
    }
    await inspectLocalState();
  }, [inspectLocalState]);

  useEffect(() => {
    void inspectLocalState();

    const handleReconcileTrigger = () => {
      startRefresh(() => {
        void refreshAll();
      });
    };

    window.addEventListener("focus", handleReconcileTrigger);
    window.addEventListener(
      PUSH_SUBSCRIPTION_CHANGED_EVENT,
      handleReconcileTrigger,
    );
    return () => {
      window.removeEventListener("focus", handleReconcileTrigger);
      window.removeEventListener(
        PUSH_SUBSCRIPTION_CHANGED_EVENT,
        handleReconcileTrigger,
      );
    };
  }, [inspectLocalState, refreshAll]);

  const serviceAvailable = overview.featureEnabled && overview.providerReady;

  const matchingActiveCurrentDevice = overview.devices.find(
    (device) =>
      device.state === "active" &&
      device.isCurrentSession &&
      !device.needsReconnect &&
      (localBindingId ? device.id === localBindingId : hasBrowserSub),
  );

  const matchingStaleDevice = overview.devices.find(
    (device) =>
      device.state === "active" &&
      ((localBindingId && device.id === localBindingId && (!device.isCurrentSession || device.needsReconnect)) ||
        (!matchingActiveCurrentDevice && device.isCurrentSession && device.needsReconnect)),
  );

  const currentStatus: CurrentDeviceUiStatus = (() => {
    if (!serviceAvailable) return "service_unavailable";
    if (!capability) return "inactive";
    if (!capability.supported) {
      return capability.needsHomeScreenInstall
        ? "home_screen_required"
        : "unsupported";
    }
    if (capability.permission === "denied") return "permission_denied";
    if (matchingActiveCurrentDevice && hasBrowserSub && capability.permission === "granted") {
      return "active";
    }
    if (
      matchingStaleDevice ||
      (localBindingId && !matchingActiveCurrentDevice) ||
      (hasBrowserSub && capability.permission === "granted" && !matchingActiveCurrentDevice)
    ) {
      return "reconnect_required";
    }
    return "inactive";
  })();

  const statusMeta = STATUS_BADGE_MAP[currentStatus];
  const canClickActivate =
    currentStatus === "inactive" || currentStatus === "reconnect_required";

  async function handleActivateThisDevice() {
    if (!serviceAvailable || !overview.vapidPublicKey) return;
    setActionError(null);
    setIsActivating(true);

    try {
      // Permintaan izin browser HANYA dipicu dari klik eksplisit pengguna.
      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();

      if (permission !== "granted") {
        await inspectLocalState();
        setActionError(
          permission === "denied"
            ? "Izin notifikasi ditolak di browser. Aktifkan izin notifikasi di pengaturan browser untuk melanjutkan."
            : "Izin notifikasi belum diberikan.",
        );
        return;
      }

      const forceRenew = currentStatus === "reconnect_required";
      let subData = await subscribeBrowserPush(overview.vapidPublicKey, {
        forceRenew,
      });

      let registered = await registerMyPushDevice({
        endpoint: subData.endpoint,
        p256dh: subData.p256dh,
        auth: subData.auth,
        label: "Perangkat ini",
      });

      // Jika endpoint masih terikat ke akun lain di browser bersama,
      // unsubscribe dan buat subscription baru tanpa mengalihkan binding akun lama.
      if (!registered.ok && registered.code === "ENDPOINT_BOUND_OTHER_USER") {
        subData = await subscribeBrowserPush(overview.vapidPublicKey, {
          forceRenew: true,
        });
        registered = await registerMyPushDevice({
          endpoint: subData.endpoint,
          p256dh: subData.p256dh,
          auth: subData.auth,
          label: "Perangkat ini",
        });
      }

      if (!registered.ok) {
        setActionError(registered.error);
        toast.error(registered.error);
        return;
      }

      await syncLocalPushBinding({
        bindingId: registered.bindingId,
        userId: registered.userId,
        sessionId: registered.sessionId,
      });

      await refreshAll();
      toast.success("Perangkat ini berhasil diaktifkan untuk Web Push.");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal mengaktifkan Web Push pada perangkat ini.";
      setActionError(message);
      toast.error(message);
    } finally {
      setIsActivating(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setIsRevoking(true);
    try {
      const isThisBrowserBinding =
        localBindingId === revokeTarget.id || revokeTarget.isCurrentSession;
      const result = await revokeMyPushDevice({
        bindingId: revokeTarget.id,
        reason: "USER_REVOKED",
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      if (isThisBrowserBinding) {
        await clearLocalPushBindingAndNotifications(revokeTarget.id);
        await unsubscribeBrowserPush();
      }

      setRevokeTarget(null);
      await refreshAll();
      toast.success("Perangkat Web Push berhasil dinonaktifkan.");
    } catch {
      toast.error("Gagal menonaktifkan perangkat. Silakan coba lagi.");
    } finally {
      setIsRevoking(false);
    }
  }

  async function handleSaveLabel(bindingId: string) {
    const trimmed = editingLabel.trim();
    if (!trimmed) {
      toast.error("Nama perangkat tidak boleh kosong.");
      return;
    }
    setIsSavingLabel(true);
    try {
      const result = await updateMyPushDeviceLabel({
        bindingId,
        label: trimmed,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setEditingId(null);
      setEditingLabel("");
      await refreshAll();
      toast.success("Label perangkat diperbarui.");
    } finally {
      setIsSavingLabel(false);
    }
  }

  const visibleDevices = overview.devices.filter(
    (device) => device.state === "active" || device.isCurrentSession,
  );

  return (
    <>
      <Card className="rounded-[24px]">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <CardTitle>Perangkat Web Push</CardTitle>
                <CardDescription>
                  Kelola perangkat yang menerima notifikasi Web Push untuk akun Anda.
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRefreshing}
              onClick={() =>
                startRefresh(() => {
                  void refreshAll();
                })
              }
              className="gap-1.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              />
              Perbarui Status
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Status perangkat saat ini */}
          <div className="rounded-2xl border border-border bg-muted/25 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Smartphone className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium text-foreground">
                    Status Perangkat Ini
                  </span>
                  <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {statusMeta.description}
                </p>
              </div>

              {canClickActivate && (
                <Button
                  type="button"
                  onClick={() => void handleActivateThisDevice()}
                  disabled={isActivating}
                  className="min-h-11 w-full shrink-0 sm:min-h-9 sm:w-auto"
                >
                  {isActivating ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <BellRing className="mr-2 h-4 w-4" />
                  )}
                  {currentStatus === "reconnect_required"
                    ? "Hubungkan kembali perangkat ini"
                    : "Aktifkan di perangkat ini"}
                </Button>
              )}
            </div>

            {actionError && (
              <div
                role="alert"
                className="mt-3 flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
                {canClickActivate && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleActivateThisDevice()}
                    disabled={isActivating}
                    className="h-8 shrink-0"
                  >
                    Coba lagi
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Daftar perangkat terdaftar */}
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">
              Perangkat Terdaftar ({visibleDevices.length})
            </h3>

            {visibleDevices.length === 0 ? (
              <EmptyState
                icon={Laptop}
                title="Belum ada perangkat aktif"
                description="Aktifkan Web Push di perangkat ini agar notifikasi penting tetap masuk saat tab ARKA ditutup."
              />
            ) : (
              <div className="space-y-2.5">
                {visibleDevices.map((device) => {
                  const isThisDevice =
                    device.id === localBindingId || device.isCurrentSession;
                  const isEditing = editingId === device.id;

                  return (
                    <div
                      key={device.id}
                      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <Input
                              value={editingLabel}
                              onChange={(e) => setEditingLabel(e.target.value)}
                              maxLength={80}
                              aria-label="Label perangkat"
                              className="h-9 max-w-xs"
                              disabled={isSavingLabel}
                            />
                            <Button
                              type="button"
                              size="icon"
                              variant="default"
                              aria-label="Simpan label perangkat"
                              disabled={isSavingLabel}
                              onClick={() => void handleSaveLabel(device.id)}
                            >
                              {isSavingLabel ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Check className="h-4 w-4" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label="Batal ubah label"
                              disabled={isSavingLabel}
                              onClick={() => {
                                setEditingId(null);
                                setEditingLabel("");
                              }}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-medium text-foreground">
                              {device.label}
                            </p>
                            {isThisDevice && (
                              <Badge variant="default">Perangkat ini</Badge>
                            )}
                            {device.state === "active" && !device.needsReconnect && (
                              <Badge variant="success">Aktif</Badge>
                            )}
                            {device.state === "active" && device.needsReconnect && (
                              <Badge variant="warning">Hubungkan kembali</Badge>
                            )}
                            {device.state !== "active" && (
                              <Badge variant="secondary">Nonaktif</Badge>
                            )}
                          </div>
                        )}
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Aktif terakhir:{" "}
                          {formatFullJakartaDateTime(device.lastSeenAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isEditing && device.state === "active" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingId(device.id);
                              setEditingLabel(device.label);
                            }}
                            className="gap-1.5 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Ubah Nama
                          </Button>
                        )}
                        {device.state === "active" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setRevokeTarget(device)}
                            className="gap-1.5 text-xs text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Nonaktifkan
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>
              Untuk keamanan data, notifikasi Web Push pada layar terkunci hanya menampilkan pesan generik. Detail lengkap dibuka setelah autentikasi di dalam ARKA.
            </p>
          </div>
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open && !isRevoking) setRevokeTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Nonaktifkan perangkat Web Push?</AlertDialogTitle>
            <AlertDialogDescription>
              Perangkat{" "}
              <span className="font-medium text-foreground">
                {revokeTarget?.label}
              </span>{" "}
              tidak akan lagi menerima notifikasi Web Push hingga Anda mengaktifkannya kembali.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRevoking}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRevoke();
              }}
              disabled={isRevoking}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRevoking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Nonaktifkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
