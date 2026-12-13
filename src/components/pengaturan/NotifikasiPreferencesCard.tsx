"use client";

import { useState, useTransition } from "react";
import { Bell, Loader2, Mail, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  isEmailSupportedForNotificationType,
  type NotificationType,
} from "@/lib/notifications";
import {
  updateMyNotificationPreferences,
  type NotificationPreferencesRow,
} from "@/server/actions/notificationPreferences";
import {
  setMyPushPreferences,
  type MyPushDevicesOverview,
} from "@/server/actions/pushSubscriptions";

interface Props {
  initial: NotificationPreferencesRow;
  initialPush?: MyPushDevicesOverview;
}

const NOTIFICATION_TYPE_ITEMS: Array<{
  key: NotificationType;
  label: string;
  description: string;
  inAppField: keyof NotificationPreferencesRow;
  emailField?: keyof NotificationPreferencesRow;
}> = [
  {
    key: "disposisi_baru",
    label: "Disposisi Baru",
    description: "Saat Anda menerima disposisi baru.",
    inAppField: "inAppDisposisiBaru",
    emailField: "emailDisposisiBaru",
  },
  {
    key: "disposisi_deadline",
    label: "Pengingat Deadline Disposisi",
    description: "Pengingat sebelum batas waktu disposisi.",
    inAppField: "inAppDisposisiDeadline",
    emailField: "emailDisposisiDeadline",
  },
  {
    key: "surat_keluar_approval",
    label: "Permintaan Persetujuan Surat Keluar",
    description: "Saat ada surat keluar menunggu persetujuan Anda.",
    inAppField: "inAppSuratKeluarApproval",
    emailField: "emailSuratKeluarApproval",
  },
  {
    key: "surat_keluar_revisi",
    label: "Surat Keluar Direvisi",
    description: "Saat surat keluar yang Anda buat butuh revisi.",
    inAppField: "inAppSuratKeluarRevisi",
    emailField: "emailSuratKeluarRevisi",
  },
  {
    key: "surat_keluar_selesai",
    label: "Surat Keluar Selesai",
    description: "Saat surat keluar Anda selesai diarsipkan.",
    inAppField: "inAppSuratKeluarSelesai",
    emailField: "emailSuratKeluarSelesai",
  },
  {
    key: "surat_masuk_baru",
    label: "Surat Masuk Baru",
    description: "Saat ada surat masuk baru di unit Anda.",
    inAppField: "inAppSuratMasukBaru",
    emailField: "emailSuratMasukBaru",
  },
  {
    key: "project_invitation",
    label: "Undangan Project",
    description: "Saat Anda ditambahkan sebagai anggota project.",
    inAppField: "inAppProjectInvitation",
    emailField: "emailProjectInvitation",
  },
  {
    key: "mention",
    label: "Mention Project",
    description: "Saat nama Anda disebut dalam komentar project.",
    inAppField: "inAppProjectMention",
    emailField: "emailProjectMention",
  },
  {
    key: "project_update",
    label: "Update Project",
    description: "Saat ada pembaruan penting pada project Anda.",
    inAppField: "inAppProjectUpdate",
    emailField: "emailProjectUpdate",
  },
  {
    key: "honorarium_status",
    label: "Status Honorarium",
    description: "Saat batch honorarium berubah status.",
    inAppField: "inAppHonorariumStatus",
    emailField: "emailHonorariumStatus",
  },
  {
    key: "cuti_approval",
    label: "Permintaan Persetujuan Cuti",
    description: "Saat ada pengajuan cuti menunggu persetujuan Anda.",
    inAppField: "inAppCutiApproval",
    emailField: "emailCutiApproval",
  },
  {
    key: "cuti_status",
    label: "Status Pengajuan Cuti",
    description: "Saat pengajuan cuti Anda diproses, disetujui, atau ditolak.",
    inAppField: "inAppCutiStatus",
    emailField: "emailCutiStatus",
  },
  {
    key: "absensi_correction_requested",
    label: "Permintaan Koreksi Absensi",
    description: "Saat ada pengajuan koreksi absensi menunggu keputusan Anda.",
    inAppField: "inAppAbsensiCorrectionRequested",
  },
  {
    key: "absensi_correction_status",
    label: "Status Koreksi Absensi",
    description: "Saat pengajuan koreksi absensi Anda diputuskan.",
    inAppField: "inAppAbsensiCorrectionStatus",
  },
  {
    key: "absensi_reminder",
    label: "Pengingat Absensi",
    description: "Pengingat masuk dan pulang sesuai jadwal shift Anda.",
    inAppField: "inAppAbsensiReminder",
  },
  {
    key: "system",
    label: "Sistem",
    description: "Notifikasi operasional umum, pengumuman, chat, dan jadwal.",
    inAppField: "inAppSystem",
    emailField: "emailSystem",
  },
];

export function NotifikasiPreferencesCard({ initial, initialPush }: Props) {
  const [isPending, startTransition] = useTransition();
  const [isMasterPending, startMasterTransition] = useTransition();
  const [state, setState] = useState<NotificationPreferencesRow>(initial);
  const [pushMaster, setPushMaster] = useState<boolean>(
    initialPush?.pushMasterEnabled ?? false,
  );
  const [pushTypes, setPushTypes] = useState<Record<NotificationType, boolean>>(
    () =>
      initialPush?.pushTypeOverrides ??
      NOTIFICATION_TYPE_ITEMS.reduce(
        (acc, item) => {
          acc[item.key] = true;
          return acc;
        },
        {} as Record<NotificationType, boolean>,
      ),
  );

  const pushServiceAvailable = Boolean(
    initialPush?.featureEnabled && initialPush?.providerReady,
  );

  function setField<K extends keyof NotificationPreferencesRow>(
    key: K,
    value: NotificationPreferencesRow[K],
  ) {
    setState((prev) => ({ ...prev, [key]: value }));
  }

  function handleMasterPushToggle(nextEnabled: boolean) {
    if (!pushServiceAvailable) return;
    const previous = pushMaster;
    startMasterTransition(async () => {
      const result = await setMyPushPreferences({ enabled: nextEnabled });
      if (result.ok) {
        setPushMaster(nextEnabled);
        toast.success(
          nextEnabled
            ? "Preferensi master Web Push diaktifkan."
            : "Web Push dinonaktifkan. Pengiriman berikutnya dihentikan.",
        );
      } else {
        setPushMaster(previous);
        toast.error(result.error);
      }
    });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const inAppEmailResult = await updateMyNotificationPreferences({
        inAppDisposisiBaru: state.inAppDisposisiBaru,
        inAppDisposisiDeadline: state.inAppDisposisiDeadline,
        inAppSuratKeluarApproval: state.inAppSuratKeluarApproval,
        inAppSuratKeluarRevisi: state.inAppSuratKeluarRevisi,
        inAppSuratKeluarSelesai: state.inAppSuratKeluarSelesai,
        inAppSuratMasukBaru: state.inAppSuratMasukBaru,
        inAppProjectInvitation: state.inAppProjectInvitation,
        inAppProjectMention: state.inAppProjectMention,
        inAppProjectUpdate: state.inAppProjectUpdate,
        inAppHonorariumStatus: state.inAppHonorariumStatus,
        inAppCutiApproval: state.inAppCutiApproval,
        inAppCutiStatus: state.inAppCutiStatus,
        inAppAbsensiCorrectionRequested: state.inAppAbsensiCorrectionRequested,
        inAppAbsensiCorrectionStatus: state.inAppAbsensiCorrectionStatus,
        inAppAbsensiReminder: state.inAppAbsensiReminder,
        inAppSystem: state.inAppSystem,
        emailDisposisiBaru: state.emailDisposisiBaru,
        emailDisposisiDeadline: state.emailDisposisiDeadline,
        emailSuratKeluarApproval: state.emailSuratKeluarApproval,
        emailSuratKeluarRevisi: state.emailSuratKeluarRevisi,
        emailSuratKeluarSelesai: state.emailSuratKeluarSelesai,
        emailSuratMasukBaru: state.emailSuratMasukBaru,
        emailProjectInvitation: state.emailProjectInvitation,
        emailProjectMention: state.emailProjectMention,
        emailProjectUpdate: state.emailProjectUpdate,
        emailHonorariumStatus: state.emailHonorariumStatus,
        emailCutiApproval: state.emailCutiApproval,
        emailCutiStatus: state.emailCutiStatus,
        emailSystem: state.emailSystem,
        deadlineReminderDays: state.deadlineReminderDays,
      });

      if (!inAppEmailResult.ok) {
        toast.error(inAppEmailResult.error);
        return;
      }

      if (initialPush && pushServiceAvailable) {
        const pushResult = await setMyPushPreferences({
          enabled: pushMaster,
          typeOverrides: pushTypes,
        });
        if (!pushResult.ok) {
          toast.error(pushResult.error);
          return;
        }
      }

      toast.success("Preferensi notifikasi berhasil disimpan.");
    });
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Bell className="h-5 w-5" />
          </div>
          <div>
            <CardTitle>Preferensi Notifikasi</CardTitle>
            <CardDescription>
              Atur jenis notifikasi yang Anda terima di aplikasi, email, maupun Web Push secara terpisah.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Master Web Push Opt-in */}
          {initialPush && (
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Smartphone className="h-4 w-4 text-primary" />
                  <p className="text-sm font-medium text-foreground">
                    Notifikasi Web Push
                  </p>
                  {!pushServiceAvailable && (
                    <Badge variant="secondary">Layanan sementara tidak tersedia</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {pushServiceAvailable
                    ? "Kontrol utama pengiriman Web Push di akun Anda. Mematikan tombol ini langsung menghentikan pengiriman push berikutnya tanpa memengaruhi In-App atau Email."
                    : "Layanan Web Push belum diaktifkan untuk akun atau lingkungan ini. Notifikasi In-App dan Email tetap berjalan normal."}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <span className="text-xs text-muted-foreground sm:hidden">
                  {pushMaster ? "Aktif" : "Nonaktif"}
                </span>
                <Switch
                  aria-label="Aktifkan preferensi master Web Push"
                  checked={pushMaster}
                  disabled={!pushServiceAvailable || isMasterPending || isPending}
                  onCheckedChange={handleMasterPushToggle}
                />
              </div>
            </div>
          )}

          {/* Header row desktop */}
          <div
            className={`hidden items-center gap-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:grid ${
              initialPush
                ? "sm:grid-cols-[1fr_auto_auto_auto]"
                : "sm:grid-cols-[1fr_auto_auto]"
            }`}
          >
            <div>Jenis Notifikasi</div>
            <div className="flex w-20 items-center justify-center gap-1.5">
              <Bell className="h-3.5 w-3.5" /> In-App
            </div>
            <div className="flex w-24 items-center justify-center gap-1.5">
              <Mail className="h-3.5 w-3.5" /> Email
            </div>
            {initialPush && (
              <div className="flex w-24 items-center justify-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5" /> Web Push
              </div>
            )}
          </div>

          <div className="space-y-3">
            {NOTIFICATION_TYPE_ITEMS.map((item) => {
              const emailSupported = isEmailSupportedForNotificationType(item.key);
              const pushDisabled =
                !pushServiceAvailable || !pushMaster || isPending || isMasterPending;

              return (
                <div
                  key={item.key}
                  className={`grid grid-cols-1 gap-3 rounded-2xl border border-border bg-muted/25 px-4 py-3 sm:items-center sm:gap-4 ${
                    initialPush
                      ? "sm:grid-cols-[1fr_auto_auto_auto]"
                      : "sm:grid-cols-[1fr_auto_auto]"
                  }`}
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.description}
                    </p>
                  </div>

                  {/* Kanal In-App */}
                  <ChannelSwitchCell
                    label="In-App"
                    ariaLabel={`In-App untuk ${item.label}`}
                    checked={Boolean(state[item.inAppField])}
                    disabled={isPending}
                    onCheckedChange={(v) => setField(item.inAppField, v as never)}
                    widthClass="sm:w-20"
                  />

                  {/* Kanal Email */}
                  {emailSupported && item.emailField ? (
                    <ChannelSwitchCell
                      label="Email"
                      ariaLabel={`Email untuk ${item.label}`}
                      checked={Boolean(state[item.emailField])}
                      disabled={isPending}
                      onCheckedChange={(v) => setField(item.emailField!, v as never)}
                      widthClass="sm:w-24"
                    />
                  ) : (
                    <div className="flex w-full items-center justify-between gap-2 sm:w-24 sm:justify-center">
                      <span className="text-xs text-muted-foreground sm:hidden">
                        Email
                      </span>
                      <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                        Belum tersedia
                      </Badge>
                    </div>
                  )}

                  {/* Kanal Web Push */}
                  {initialPush && (
                    <ChannelSwitchCell
                      label="Web Push"
                      ariaLabel={`Web Push untuk ${item.label}`}
                      checked={pushMaster ? Boolean(pushTypes[item.key]) : false}
                      disabled={pushDisabled}
                      onCheckedChange={(v) =>
                        setPushTypes((prev) => ({ ...prev, [item.key]: v }))
                      }
                      widthClass="sm:w-24"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="deadlineReminderDays">
              Pengingat Deadline Disposisi (hari sebelum)
            </Label>
            <Input
              id="deadlineReminderDays"
              type="number"
              min={0}
              max={30}
              value={state.deadlineReminderDays}
              onChange={(e) =>
                setField(
                  "deadlineReminderDays",
                  Math.max(0, Math.min(30, Number(e.target.value) || 0)) as never,
                )
              }
              className="w-full max-w-[180px]"
            />
            <p className="text-xs text-muted-foreground">
              Berapa hari sebelum deadline disposisi Anda mendapat pengingat. Atur 0
              untuk menonaktifkan.
            </p>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Simpan Preferensi
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function ChannelSwitchCell({
  label,
  ariaLabel,
  checked,
  disabled,
  onCheckedChange,
  widthClass,
}: {
  label: string;
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (v: boolean) => void;
  widthClass: string;
}) {
  return (
    <div
      className={`flex w-full items-center justify-between gap-2 ${widthClass} sm:justify-center`}
    >
      <span className="text-xs text-muted-foreground sm:hidden">{label}</span>
      <Switch
        aria-label={ariaLabel}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
