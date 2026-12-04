"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Database,
  HardDrive,
  Info,
  Mail,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
