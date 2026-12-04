"use client";

import { useState, useTransition } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  Database,
  FolderOpen,
  HardDrive,
  Info,
  Loader2,
  Mail,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import { KonfigurasiSistemCard } from "./KonfigurasiSistemCard";
import { TestConnectionCard } from "./TestConnectionCard";
import { WhatsappBotStatusCard } from "./WhatsappBotStatusCard";
import type { SystemSettingsRow } from "@/server/actions/systemSettings";
import { WhatsappTemplateSettingsCard } from "./WhatsappTemplateSettingsCard";
import type { WhatsappTemplateRow } from "@/server/actions/jadwal-otomatis/whatsapp";
import { getHostedStorageOverview } from "@/server/actions/systemConfig";
import type {
  HostedStorageHealth,
  HostedStorageStats,
} from "@/lib/storage/providers/hosted";

export interface SystemEnvStatus {
  storageProvider: "local" | "cloudinary" | "hosted" | "hybrid";
  storageMaxFileMb: number;
  storagePublicBaseUrl: string;
  storageLocalDir: string;
  allowedMimeTypes: string[];
  cloudinaryReady: boolean;
  hostedReady: boolean;
  hostedBaseUrl: string;
  hybridCloudinaryFolders: string[];
  mailjetReady: boolean;
  brevoReady: boolean;
  databaseReady: boolean;
  authSecretReady: boolean;
  fonnteConfigured: boolean;
}

interface SistemStatusSectionProps {
  systemSettings: SystemSettingsRow;
  isAdmin: boolean;
  whatsappTemplates: WhatsappTemplateRow[];
  envStatus: SystemEnvStatus;
}

type StatusTone = "ready" | "warning" | "neutral";

interface StatusItem {
  label: string;
  value: string;
  tone: StatusTone;
  detail?: string;
}

export function SistemStatusSection({
  systemSettings,
  isAdmin,
  whatsappTemplates,
  envStatus,
}: SistemStatusSectionProps) {
  const [infraOpen, setInfraOpen] = useState(false);

  const {
    storageProvider,
    allowedMimeTypes,
    cloudinaryReady,
    hostedReady,
    hostedBaseUrl,
    hybridCloudinaryFolders,
    mailjetReady,
    brevoReady,
  } = envStatus;

  const activeEmailProvider = systemSettings.emailProvider;
  const activeEmailReady = activeEmailProvider === "brevo" ? brevoReady : mailjetReady;
  const emailLabel = activeEmailProvider === "brevo" ? "Brevo" : "Mailjet";

  const storageProviderTone: StatusTone =
    storageProvider === "local"
      ? "neutral"
      : storageProvider === "cloudinary"
        ? cloudinaryReady
          ? "ready"
          : "warning"
        : storageProvider === "hosted"
          ? hostedReady
            ? "ready"
            : "warning"
          : cloudinaryReady && hostedReady
            ? "ready"
            : "warning";

  const storageProviderDetail =
    storageProvider === "local"
      ? "Cocok untuk development dan operasional lokal terbatas."
      : storageProvider === "hybrid"
        ? `Gambar/publik (${hybridCloudinaryFolders.join(", ")}) -> Cloudinary; dokumen arsip lainnya -> Hostinger.`
        : storageProvider === "hosted"
          ? "Semua file disimpan di Hostinger PHP Bridge dengan proteksi Signed URL + RBAC."
          : "Semua file disimpan di Cloudinary.";

  const storageItems: StatusItem[] = [
    {
      label: "Provider aktif",
      value: storageProvider,
      tone: storageProviderTone,
      detail: storageProviderDetail,
    },
    {
      label: "Batas ukuran file",
      value: `${envStatus.storageMaxFileMb} MB`,
      tone: "neutral",
    },
    {
      label: "Base URL publik",
      value: envStatus.storagePublicBaseUrl || "-",
      tone: envStatus.storagePublicBaseUrl ? "ready" : "warning",
    },
    {
      label:
        storageProvider === "hosted" || storageProvider === "hybrid"
          ? "Endpoint Hostinger"
          : "Direktori lokal",
      value:
        storageProvider === "hosted" || storageProvider === "hybrid"
          ? hostedBaseUrl || "Belum dikonfigurasi"
          : envStatus.storageLocalDir || "-",
      tone:
        storageProvider === "hosted" || storageProvider === "hybrid"
          ? hostedReady
            ? "ready"
            : "warning"
          : storageProvider === "local"
            ? "ready"
            : "neutral",
    },
  ];

  const integrationItems: StatusItem[] = [
    {
      label: "Cloudinary",
      value: cloudinaryReady ? "Siap" : "Belum dikonfigurasi",
      tone:
        cloudinaryReady
          ? "ready"
          : storageProvider === "cloudinary" || storageProvider === "hybrid"
            ? "warning"
            : "neutral",
      detail:
        storageProvider === "hybrid"
          ? `Dipakai untuk aset gambar/publik (${hybridCloudinaryFolders.join(", ")}).`
          : "Keputusan penggunaan Cloudinary tidak wajib menjadi blocker selama provider storage lain masih dipakai.",
    },
    {
      label: "Hostinger Storage Bridge",
      value: hostedReady ? "Siap" : "Belum dikonfigurasi",
      tone:
        hostedReady
          ? "ready"
          : storageProvider === "hosted" || storageProvider === "hybrid"
            ? "warning"
            : "neutral",
      detail: hostedReady
        ? `Terhubung ke ${hostedBaseUrl} dengan HMAC Signed URL.`
        : "Set HOSTED_STORAGE_BASE_URL dan HOSTED_STORAGE_SECRET untuk mengaktifkan penyimpanan dokumen di Hostinger.",
    },
    {
      label: `Email ${emailLabel} (aktif)`,
      value: activeEmailReady ? "Siap" : "Belum lengkap",
      tone: activeEmailReady ? "ready" : "warning",
      detail: `Provider email aktif: ${emailLabel}. Dipakai untuk notifikasi disposisi dan komunikasi sistem.`,
    },
    {
      label: "Email Mailjet",
      value: mailjetReady ? "Siap" : "Belum dikonfigurasi",
      tone: mailjetReady ? "ready" : "neutral",
      detail: mailjetReady
        ? "Kredensial Mailjet lengkap."
        : "Env Mailjet belum lengkap. Tersedia sebagai opsi jika dikonfigurasi.",
    },
    {
      label: "Email Brevo",
      value: brevoReady ? "Siap" : "Belum dikonfigurasi",
      tone: brevoReady ? "ready" : "neutral",
      detail: brevoReady
        ? "Kredensial Brevo lengkap."
        : "Env Brevo belum lengkap. Tersedia sebagai opsi jika dikonfigurasi.",
    },
  ];

  const systemItems: StatusItem[] = [
    {
      label: "Environment",
      value: process.env.NODE_ENV || "development",
      tone: process.env.NODE_ENV === "production" ? "ready" : "neutral",
    },
    {
      label: "Timezone bisnis",
      value: "Asia/Jakarta",
      tone: "ready",
    },
    {
      label: "Database",
      value: envStatus.databaseReady ? "Tersedia" : "Belum dikonfigurasi",
      tone: envStatus.databaseReady ? "ready" : "warning",
    },
    {
      label: "Auth secret",
      value: envStatus.authSecretReady ? "Tersedia" : "Belum dikonfigurasi",
      tone: envStatus.authSecretReady ? "ready" : "warning",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Section 1: Actionable — Konfigurasi & Test */}
      <section className="grid gap-6 xl:grid-cols-2">
        <KonfigurasiSistemCard
          initial={systemSettings}
          isAdmin={isAdmin}
          mailjetReady={mailjetReady}
          brevoReady={brevoReady}
        />
        <TestConnectionCard isAdmin={isAdmin} emailProvider={systemSettings.emailProvider} />
      </section>

      {/* Section 2: WhatsApp */}
      <section>
        <WhatsappBotStatusCard
          enabled={systemSettings.whatsappBotEnabled}
          fonnteConfigured={envStatus.fonnteConfigured}
        />
      </section>

      <section>
        <WhatsappTemplateSettingsCard
          templates={whatsappTemplates}
          isAdmin={isAdmin}
        />
      </section>

      {/* Section 3: Status Infrastruktur — Collapsible */}
      <section>
        <div className="rounded-[24px] border border-border bg-card">
          <button
            type="button"
            onClick={() => setInfraOpen((v) => !v)}
            className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors hover:bg-muted/40 rounded-[24px]"
            aria-expanded={infraOpen}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <Info className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Status Infrastruktur
                </p>
                <p className="text-xs text-muted-foreground">
                  Storage, integrasi eksternal, runtime — read-only dari environment.
                </p>
              </div>
            </div>
            <ChevronDown
              className={cn(
                "h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200",
                infraOpen && "rotate-180",
              )}
            />
          </button>

          {infraOpen && (
            <div className="space-y-6 px-6 pb-6 pt-2">
              {/* Status cards grid */}
              <div className="grid gap-6 xl:grid-cols-2">
                <SettingsCard
                  icon={HardDrive}
                  title="Storage File"
                  description="Konfigurasi upload file untuk surat masuk, surat keluar, lampiran, dan file final."
                  items={storageItems}
                />
                <SettingsCard
                  icon={Mail}
                  title="Integrasi Eksternal"
                  description="Status provider tambahan. Nilai rahasia tidak ditampilkan di UI."
                  items={integrationItems}
                />
                <SettingsCard
                  icon={Database}
                  title="Sistem"
                  description="Status dasar runtime aplikasi dan komponen wajib server."
                  items={systemItems}
                />
                {hostedReady && isAdmin ? (
                  <HostingerStorageMonitorCard hostedBaseUrl={hostedBaseUrl} />
                ) : null}
              </div>

              {/* MIME types — inline */}
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">
                  Tipe File Diizinkan
                </p>
                <div className="flex flex-wrap gap-2">
                  {allowedMimeTypes.map((mimeType) => (
                    <Badge key={mimeType} variant="secondary" className="rounded-full">
                      {mimeType}
                    </Badge>
                  ))}
                </div>
              </div>

              {/* Inline info note — replaces "Catatan Pengelolaan" card */}
              <div className="flex items-start gap-3 rounded-2xl border border-border bg-muted/35 px-4 py-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <p className="text-xs leading-5 text-muted-foreground">
                  Perubahan secret seperti database URL, auth secret, API key, dan API
                  secret tetap dilakukan melalui file environment atau panel hosting.
                  Jika Cloudinary belum diputuskan, sistem tetap bisa berjalan dengan
                  storage lokal.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function SettingsCard({
  icon: Icon,
  title,
  description,
  items,
}: {
  icon: typeof HardDrive;
  title: string;
  description: string;
  items: StatusItem[];
}) {
  return (
    <Card className="rounded-[24px]">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.map((item) => (
          <StatusRow key={item.label} item={item} />
        ))}
      </CardContent>
    </Card>
  );
}

function StatusRow({ item }: { item: StatusItem }) {
  const Icon = item.tone === "warning" ? TriangleAlert : CheckCircle2;
  return (
    <div className="rounded-2xl border border-border bg-muted/25 px-4 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-medium text-foreground">{item.label}</p>
          {item.detail ? (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {item.detail}
            </p>
          ) : null}
        </div>
        <Badge
          variant="outline"
          className={cn(
            "w-fit gap-1.5 rounded-full",
            item.tone === "ready" && "border-emerald-200 bg-emerald-50 text-emerald-700",
            item.tone === "warning" && "border-amber-200 bg-amber-50 text-amber-700",
            item.tone === "neutral" && "border-border bg-background text-foreground",
          )}
        >
          <Icon className="h-3.5 w-3.5" />
          {item.value}
        </Badge>
      </div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function HostingerStorageMonitorCard({ hostedBaseUrl }: { hostedBaseUrl: string }) {
  const [isPending, startTransition] = useTransition();
  const [overview, setOverview] = useState<{
    health: HostedStorageHealth;
    stats: HostedStorageStats | null;
    statsError?: string;
  } | null>(null);

  function handleLoad() {
    startTransition(async () => {
      const res = await getHostedStorageOverview();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOverview({
        health: res.health,
        stats: res.stats,
        statsError: res.statsError,
      });
      if (!res.health.ok) {
        toast.error(`Bridge Hostinger tidak merespons: ${res.health.error ?? "Unknown error"}`);
      } else if (res.statsError) {
        toast.warning(res.statsError);
      }
    });
  }

  return (
    <Card className="rounded-[24px]">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Monitoring Hostinger</CardTitle>
              <CardDescription className="break-all">
                Pemakaian kapasitas & latency {hostedBaseUrl}
              </CardDescription>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLoad}
            disabled={isPending}
            className="w-full sm:w-auto"
          >
            {isPending ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-3.5 w-3.5" />
            )}
            {overview ? "Refresh" : "Cek Statistik"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!overview ? (
          <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-4 py-4 text-xs text-muted-foreground">
            Klik <strong>Cek Statistik</strong> untuk memeriksa latency health check, jumlah file,
            dan pemakaian disk per folder di Hostinger.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-border bg-muted/25 px-3.5 py-3">
                <p className="text-[11px] text-muted-foreground">Status Bridge</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {overview.health.ok ? `Online (${overview.health.latencyMs}ms)` : "Offline"}
                </p>
                {overview.health.bridgeVersion ? (
                  <p className="text-[11px] text-muted-foreground">
                    v{overview.health.bridgeVersion}
                  </p>
                ) : null}
              </div>

              <div className="rounded-2xl border border-border bg-muted/25 px-3.5 py-3">
                <p className="text-[11px] text-muted-foreground">Total Arsip ARKA</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {overview.stats ? formatBytes(overview.stats.totalBytes) : "-"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {overview.stats ? `${overview.stats.totalFiles.toLocaleString("id-ID")} file` : "Belum tersedia"}
                </p>
              </div>

              <div className="col-span-2 rounded-2xl border border-border bg-muted/25 px-3.5 py-3 sm:col-span-1">
                <p className="text-[11px] text-muted-foreground">Sisa Disk Server</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {overview.stats?.diskFreeBytes != null
                    ? formatBytes(overview.stats.diskFreeBytes)
                    : "-"}
                </p>
                {overview.stats?.diskTotalBytes != null ? (
                  <p className="text-[11px] text-muted-foreground">
                    dari {formatBytes(overview.stats.diskTotalBytes)}
                  </p>
                ) : null}
              </div>
            </div>

            {overview.statsError ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                {overview.statsError}
              </div>
            ) : null}

            {overview.stats && overview.stats.folders.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Rincian per Folder
                </p>
                <div className="space-y-1.5">
                  {overview.stats.folders.map((folder) => (
                    <div
                      key={folder.name}
                      className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    >
                      <span className="flex items-center gap-2 font-medium text-foreground">
                        <FolderOpen className="h-3.5 w-3.5 text-muted-foreground" />
                        {folder.name}
                      </span>
                      <span className="text-muted-foreground">
                        {folder.files.toLocaleString("id-ID")} file &middot; {formatBytes(folder.bytes)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
