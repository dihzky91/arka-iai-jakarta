import type { Metadata } from "next";
import { eq, or } from "drizzle-orm";
import { getSystemSettings } from "@/server/actions/systemSettings";
import { db } from "@/server/db";
import { verification } from "@/server/db/schema";
import { ResetPasswordClient } from "./ResetPasswordClient";

type ResetPasswordPageProps = {
  searchParams?: Promise<{ token?: string; invite?: string; error?: string }>;
};

export async function generateMetadata({
  searchParams,
}: ResetPasswordPageProps): Promise<Metadata> {
  const [resolvedSearchParams, settings] = await Promise.all([
    searchParams,
    getSystemSettings(),
  ]);

  const isInvite = resolvedSearchParams?.invite === "1";
  const systemName = settings.namaSistem || "ARKA IAI Jakarta";
  const title = isInvite
    ? `Aktivasi Akun — ${systemName}`
    : `Reset Kata Sandi — ${systemName}`;
  const description = isInvite
    ? `Aktifkan akun Anda dan atur kata sandi baru untuk mengakses ${systemName}.`
    : `Atur ulang kata sandi akun Anda di ${systemName}.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      ...(settings.logoUrl ? { images: [settings.logoUrl] } : {}),
    },
  };
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const [resolvedSearchParams, settings] = await Promise.all([
    searchParams,
    getSystemSettings(),
  ]);

  const token = resolvedSearchParams?.token ?? "";
  const isInvite = resolvedSearchParams?.invite === "1";
  let linkError = resolvedSearchParams?.error ?? null;

  // Periksa apakah token masih aktif sebelum menampilkan formulir.
  if (token && !linkError) {
    const [row] = await db
      .select({
        expiresAt: verification.expiresAt,
      })
      .from(verification)
      .where(
        or(
          eq(verification.value, token),
          eq(verification.identifier, `reset-password:${token}`),
        ),
      )
      .limit(1);

    if (!row || row.expiresAt < new Date()) {
      linkError = "TOKEN_USED_OR_EXPIRED";
    }
  }

  return (
    <ResetPasswordClient
      token={token}
      isInvite={isInvite}
      linkError={linkError}
      systemIdentity={{
        namaSistem: settings.namaSistem,
        logoUrl: settings.logoUrl,
      }}
    />
  );
}
