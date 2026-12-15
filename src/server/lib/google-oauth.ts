import { eq } from "drizzle-orm";
import { decryptSecret, encryptSecret } from "@/lib/security/token-cipher";
import { db } from "@/server/db";
import { googleIntegrations } from "@/server/db/schema";

export const GOOGLE_OAUTH_STATE_COOKIE = "arka_google_oauth_state";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

const GOOGLE_SHEETS_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
].join(" ");

/**
 * Mengekstrak Spreadsheet ID dari URL Google Sheets atau string ID langsung.
 */
export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{15,}$/.test(trimmed)) return trimmed;
  return null;
}

export function buildSpreadsheetEmbedUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?rm=minimal`;
}

export function buildSpreadsheetDirectUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_SHEETS_SCOPES);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}> {
  const body = new URLSearchParams({
    code: params.code,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: "authorization_code",
  });

  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!res.ok || !json.access_token) {
    throw new Error(
      json.error_description || json.error || "Gagal menukar authorization code.",
    );
  }

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresIn: json.expires_in ?? 3600,
  };
}

export async function getValidGoogleAccessToken(): Promise<string | null> {
  const [config] = await db
    .select()
    .from(googleIntegrations)
    .where(eq(googleIntegrations.provider, "google_sheets"))
    .limit(1);

  if (!config || !config.isEnabled) return null;

  const accessToken = decryptSecret(config.accessTokenEncrypted);
  const refreshToken = decryptSecret(config.refreshTokenEncrypted);
  const clientSecret = decryptSecret(config.clientSecretEncrypted);

  const isExpired =
    !config.tokenExpiresAt ||
    config.tokenExpiresAt.getTime() <= Date.now() + 60_000;

  if (accessToken && !isExpired) {
    return accessToken;
  }

  if (!refreshToken || !config.clientId || !clientSecret) {
    return null;
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!res.ok || !json.access_token) {
    return null;
  }

  await db
    .update(googleIntegrations)
    .set({
      accessTokenEncrypted: encryptSecret(json.access_token),
      tokenExpiresAt: new Date(Date.now() + (json.expires_in ?? 3600) * 1000),
      updatedAt: new Date(),
    })
    .where(eq(googleIntegrations.id, config.id));

  return json.access_token;
}

export async function createGoogleSpreadsheetRemote(params: {
  title: string;
  accessToken: string;
}): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const res = await fetch(GOOGLE_SHEETS_API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      properties: { title: params.title },
    }),
  });

  const json = (await res.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    error?: { message?: string };
  };

  if (!res.ok || !json.spreadsheetId) {
    throw new Error(
      json.error?.message || "Gagal membuat Google Spreadsheet baru via API.",
    );
  }

  return {
    spreadsheetId: json.spreadsheetId,
    spreadsheetUrl:
      json.spreadsheetUrl ?? buildSpreadsheetDirectUrl(json.spreadsheetId),
  };
}
