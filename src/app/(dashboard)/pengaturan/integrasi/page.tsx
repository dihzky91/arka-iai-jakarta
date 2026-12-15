import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { GoogleIntegrationClient } from "@/components/settings/GoogleIntegrationClient";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getGoogleIntegrationSettings } from "@/server/actions/googleSheets";

export const metadata: Metadata = {
  title: "Integrasi Google | ARKA",
};

export default async function GoogleIntegrasiSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string }>;
}) {
  const access = await getCurrentUserAccess();
  const allowed =
    access?.isSuperAdmin === true ||
    access?.capabilities.includes("sheets:configure") ||
    access?.capabilities.includes("pengaturan:manage");

  if (!allowed) {
    redirect("/dashboard");
  }

  const [settings, params] = await Promise.all([
    getGoogleIntegrationSettings(),
    searchParams,
  ]);

  return (
    <PageWrapper
      title="Integrasi Google"
      description="Konfigurasi OAuth 2.0 untuk menghubungkan ARKA dengan Google Sheets."
    >
      <GoogleIntegrationClient
        initialSettings={settings}
        oauthStatus={params.status}
        oauthError={params.error}
      />
    </PageWrapper>
  );
}
