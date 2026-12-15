"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  saveGoogleIntegrationSettings,
  type GoogleIntegrationSettingsDTO,
} from "@/server/actions/googleSheets";

interface GoogleIntegrationClientProps {
  initialSettings: GoogleIntegrationSettingsDTO;
  oauthStatus?: string;
  oauthError?: string;
}

export function GoogleIntegrationClient({
  initialSettings,
  oauthStatus,
  oauthError,
}: GoogleIntegrationClientProps) {
  const [isEnabled, setIsEnabled] = useState(initialSettings.isEnabled);
  const [clientId, setClientId] = useState(initialSettings.clientId);
  const [clientSecret, setClientSecret] = useState("");
  const [saving, setSaving] = useState(false);

  const handleCopyUri = async () => {
    await navigator.clipboard.writeText(initialSettings.redirectUri);
    toast.success("Authorized Redirect URI disalin ke clipboard.");
  };

  const handleSaveAndAuthorize = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveGoogleIntegrationSettings({
        isEnabled,
        clientId,
        clientSecret: clientSecret || undefined,
      });

      if (res.authUrl) {
        toast.success("Pengaturan disimpan. Mengarahkan ke otorisasi Google...");
        window.location.href = res.authUrl;
        return;
      }

      toast.success("Pengaturan integrasi Google Sheets berhasil disimpan.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal menyimpan pengaturan integrasi.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Integrasi Google Sheets</CardTitle>
            <CardDescription>
              Hubungkan ARKA dengan Google Cloud Console untuk membuat & mengelola spreadsheet secara langsung.
            </CardDescription>
          </div>
          <Badge variant={initialSettings.isAuthorized ? "default" : "secondary"}>
            {initialSettings.isAuthorized ? (
              <span className="flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Authorized
              </span>
            ) : (
              "Not Authorized"
            )}
          </Badge>
        </div>
      </CardHeader>

      <CardContent>
        {oauthStatus === "authorized" && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            Akun Google berhasil diotorisasi dan siap digunakan.
          </div>
        )}
        {oauthError && (
          <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            Otorisasi gagal: {oauthError}
          </div>
        )}

        <form onSubmit={handleSaveAndAuthorize} className="space-y-5">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label htmlFor="integrate-sheets" className="text-sm font-medium">
                Integrate Google Sheets
              </Label>
              <p className="text-xs text-muted-foreground">
                Aktifkan integrasi OAuth 2.0 untuk membuat spreadsheet baru dari ARKA.
              </p>
            </div>
            <Switch
              id="integrate-sheets"
              checked={isEnabled}
              onCheckedChange={setIsEnabled}
            />
          </div>

          <div className="text-xs text-muted-foreground">
            Dapatkan kredensial aplikasi dari{" "}
            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Google API Console
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="space-y-2">
            <Label htmlFor="google-client-id">Client ID</Label>
            <Input
              id="google-client-id"
              placeholder="xxxxxxxxxx.apps.googleusercontent.com"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="google-client-secret">Client Secret</Label>
            <Input
              id="google-client-secret"
              type="password"
              placeholder={
                initialSettings.hasClientSecret
                  ? "•••••••••••••••• (kosongkan jika tidak diubah)"
                  : "GOCSPX-..."
              }
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              Tambahkan URL ini di Authorized Redirect URI (Google Console)
            </Label>
            <div className="flex gap-2">
              <Input
                readOnly
                value={initialSettings.redirectUri}
                className="bg-muted font-mono text-xs"
              />
              <Button type="button" variant="outline" size="icon" onClick={handleCopyUri}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEnabled ? "Save & Authorize" : "Simpan Pengaturan"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
