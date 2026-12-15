import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { decryptSecret, encryptSecret } from "@/lib/security/token-cipher";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import { googleIntegrations } from "@/server/db/schema";
import { exchangeGoogleAuthCode, GOOGLE_OAUTH_STATE_COOKIE } from "@/server/lib/google-oauth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || env.BETTER_AUTH_URL || request.nextUrl.origin;
  const redirectTarget = new URL("/pengaturan/integrasi", baseUrl);

  try {
    const session = await getSession();
    if (!session) {
      redirectTarget.searchParams.set("error", "unauthorized");
      return NextResponse.redirect(redirectTarget);
    }

    const access = await getCurrentUserAccess();
    const allowed =
      access?.isSuperAdmin === true ||
      access?.capabilities.includes("sheets:configure") ||
      access?.capabilities.includes("pengaturan:manage");

    if (!allowed) {
      redirectTarget.searchParams.set("error", "forbidden");
      return NextResponse.redirect(redirectTarget);
    }

    // Tolak callback yang tidak diawali dari sesi browser ini (CSRF).
    const state = request.nextUrl.searchParams.get("state");
    const expectedState = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
    if (!state || !expectedState || state !== expectedState) {
      redirectTarget.searchParams.set("error", "invalid_state");
      return NextResponse.redirect(redirectTarget);
    }

    const code = request.nextUrl.searchParams.get("code");
    const oauthError = request.nextUrl.searchParams.get("error");
    if (oauthError || !code) {
      redirectTarget.searchParams.set("error", oauthError || "missing_code");
      return NextResponse.redirect(redirectTarget);
    }

    const [config] = await db
      .select()
      .from(googleIntegrations)
      .where(eq(googleIntegrations.provider, "google_sheets"))
      .limit(1);

    if (!config || !config.clientId || !config.clientSecretEncrypted) {
      redirectTarget.searchParams.set("error", "missing_credentials");
      return NextResponse.redirect(redirectTarget);
    }

    const redirectUri = `${baseUrl.replace(/\/+$/, "")}/api/integrations/google-sheets/callback`;
    const tokens = await exchangeGoogleAuthCode({
      code,
      clientId: config.clientId,
      clientSecret: decryptSecret(config.clientSecretEncrypted),
      redirectUri,
    });

    await db
      .update(googleIntegrations)
      .set({
        accessTokenEncrypted: encryptSecret(tokens.accessToken),
        ...(tokens.refreshToken
          ? { refreshTokenEncrypted: encryptSecret(tokens.refreshToken) }
          : {}),
        tokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
        authorizedBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(eq(googleIntegrations.id, config.id));

    redirectTarget.searchParams.set("status", "authorized");
    const response = NextResponse.redirect(redirectTarget);
    response.cookies.delete({
      name: GOOGLE_OAUTH_STATE_COOKIE,
      path: "/api/integrations/google-sheets",
    });
    return response;
  } catch (err) {
    console.error("[google-sheets/callback]", err);
    redirectTarget.searchParams.set("error", "exchange_failed");
    return NextResponse.redirect(redirectTarget);
  }
}
