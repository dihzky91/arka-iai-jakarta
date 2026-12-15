"use server";

import { desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { env } from "@/lib/env";
import { decryptSecret, encryptSecret } from "@/lib/security/token-cipher";
import { getCurrentUserAccess, getSession } from "@/server/actions/auth";
import { db } from "@/server/db";
import {
  divisi,
  googleIntegrations,
  googleSheetAccess,
  googleSheets,
  users,
} from "@/server/db/schema";
import { getUserDivisiId } from "@/server/lib/dokumen-acl";
import {
  buildGoogleAuthUrl,
  buildSpreadsheetDirectUrl,
  createGoogleSpreadsheetRemote,
  getValidGoogleAccessToken,
  GOOGLE_OAUTH_STATE_COOKIE,
  parseSpreadsheetId,
} from "@/server/lib/google-oauth";
import { buildDesiredShares, syncDrivePermissions } from "@/server/lib/google-drive-share";

export interface GoogleIntegrationSettingsDTO {
  isEnabled: boolean;
  clientId: string;
  hasClientSecret: boolean;
  isAuthorized: boolean;
  redirectUri: string;
  updatedAt: string | null;
}

export interface GoogleSheetItemDTO {
  id: string;
  spreadsheetId: string;
  title: string;
  description: string | null;
  sheetUrl: string;
  isPublicRead: boolean;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
  canManage: boolean;
  /** Dibuat ARKA, sehingga izin Google-nya ikut disinkronkan. */
  isManaged: boolean;
}

export interface SheetAccessRuleDTO {
  id: string;
  targetType: "divisi" | "user";
  targetId: string;
  targetLabel: string;
  permission: "manage" | "view";
}

function getRedirectUri(): string {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    env.BETTER_AUTH_URL ||
    "http://localhost:6700"
  ).replace(
    /\/+$/,
    "",
  );
  return `${baseUrl}/api/integrations/google-sheets/callback`;
}

async function requireSheetsConfigAdmin() {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  const access = await getCurrentUserAccess();
  const allowed =
    access?.isSuperAdmin === true ||
    access?.capabilities.includes("sheets:configure") ||
    access?.capabilities.includes("pengaturan:manage");
  if (!allowed) throw new Error("Forbidden");
  return session.user.id;
}

async function requireSheetsUser() {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  const access = await getCurrentUserAccess();
  const canView =
    access?.isSuperAdmin === true || access?.capabilities.includes("sheets:view");
  if (!canView) throw new Error("Anda tidak memiliki akses ke Google Sheets.");
  const canManageGlobal =
    access?.isSuperAdmin === true || access?.capabilities.includes("sheets:manage") === true;
  const userDivisiId = await getUserDivisiId(session.user.id);
  return {
    userId: session.user.id,
    userDivisiId,
    canManageGlobal,
  };
}

export async function getGoogleIntegrationSettings(): Promise<GoogleIntegrationSettingsDTO> {
  await requireSheetsConfigAdmin();
  const [row] = await db
    .select()
    .from(googleIntegrations)
    .where(eq(googleIntegrations.provider, "google_sheets"))
    .limit(1);

  return {
    isEnabled: row?.isEnabled ?? false,
    clientId: row?.clientId ?? "",
    hasClientSecret: Boolean(row?.clientSecretEncrypted),
    isAuthorized: Boolean(row?.refreshTokenEncrypted || row?.accessTokenEncrypted),
    redirectUri: getRedirectUri(),
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

const saveIntegrationSchema = z.object({
  isEnabled: z.boolean(),
  clientId: z.string().trim(),
  clientSecret: z.string().trim().optional(),
});

export async function saveGoogleIntegrationSettings(
  input: z.infer<typeof saveIntegrationSchema>,
): Promise<{ ok: true; authUrl?: string }> {
  await requireSheetsConfigAdmin();
  const parsed = saveIntegrationSchema.parse(input);

  const [existing] = await db
    .select()
    .from(googleIntegrations)
    .where(eq(googleIntegrations.provider, "google_sheets"))
    .limit(1);

  const secretToSave =
    parsed.clientSecret && parsed.clientSecret.length > 0
      ? encryptSecret(parsed.clientSecret)
      : existing?.clientSecretEncrypted ?? "";

  if (existing) {
    await db
      .update(googleIntegrations)
      .set({
        isEnabled: parsed.isEnabled,
        clientId: parsed.clientId,
        clientSecretEncrypted: secretToSave,
        updatedAt: new Date(),
      })
      .where(eq(googleIntegrations.id, existing.id));
  } else {
    await db.insert(googleIntegrations).values({
      provider: "google_sheets",
      isEnabled: parsed.isEnabled,
      clientId: parsed.clientId,
      clientSecretEncrypted: secretToSave,
    });
  }

  revalidatePath("/pengaturan/integrasi");

  if (parsed.isEnabled && parsed.clientId && decryptSecret(secretToSave)) {
    const state = crypto.randomUUID();
    (await cookies()).set(GOOGLE_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/integrations/google-sheets",
      maxAge: 600,
    });
    const authUrl = buildGoogleAuthUrl({
      clientId: parsed.clientId,
      redirectUri: getRedirectUri(),
      state,
    });
    return { ok: true, authUrl };
  }

  return { ok: true };
}

/**
 * Menyamakan izin Google Drive dengan aturan akses ARKA.
 * Mengembalikan pesan peringatan jika ada yang gagal; data ARKA tetap tersimpan.
 */
async function syncSheetSharing(
  sheetRecordId: string,
  options: { revokeAll?: boolean } = {},
): Promise<string | null> {
  const [sheet] = await db
    .select()
    .from(googleSheets)
    .where(eq(googleSheets.id, sheetRecordId))
    .limit(1);
  if (!sheet?.isManaged) return null;

  try {
    const accessToken = await getValidGoogleAccessToken();
    if (!accessToken) {
      return "Izin di Google belum disinkronkan: integrasi Google tidak terhubung.";
    }

    const [rules, allUsers] = await Promise.all([
      db.select().from(googleSheetAccess).where(eq(googleSheetAccess.sheetRecordId, sheet.id)),
      db
        .select({
          id: users.id,
          email: users.email,
          divisiId: users.divisiId,
          isActive: users.isActive,
        })
        .from(users),
    ]);

    const { failed } = await syncDrivePermissions({
      accessToken,
      spreadsheetId: sheet.spreadsheetId,
      desired: options.revokeAll
        ? new Map()
        : buildDesiredShares({
            users: allUsers,
            createdBy: sheet.createdBy,
            isPublicRead: sheet.isPublicRead,
            rules,
          }),
      arkaEmails: new Set(allUsers.map((u) => u.email.toLowerCase())),
    });

    return failed.length > 0
      ? `Izin Google gagal diperbarui untuk ${failed.length} email: ${failed.slice(0, 3).join(", ")}`
      : null;
  } catch (err) {
    console.error("[google-sheets/sync]", err);
    return "Izin di Google gagal disinkronkan. Periksa integrasi Google lalu simpan akses lagi.";
  }
}

export async function listGoogleSheets(): Promise<{
  sheets: GoogleSheetItemDTO[];
  canCreate: boolean;
  isGoogleAuthorized: boolean;
}> {
  const ctx = await requireSheetsUser();

  const [integration] = await db
    .select({
      isEnabled: googleIntegrations.isEnabled,
      refreshTokenEncrypted: googleIntegrations.refreshTokenEncrypted,
      accessTokenEncrypted: googleIntegrations.accessTokenEncrypted,
    })
    .from(googleIntegrations)
    .where(eq(googleIntegrations.provider, "google_sheets"))
    .limit(1);

  const isGoogleAuthorized = Boolean(
    integration?.isEnabled &&
      (integration.refreshTokenEncrypted || integration.accessTokenEncrypted),
  );

  const rows = await db
    .select({
      id: googleSheets.id,
      spreadsheetId: googleSheets.spreadsheetId,
      title: googleSheets.title,
      description: googleSheets.description,
      sheetUrl: googleSheets.sheetUrl,
      isPublicRead: googleSheets.isPublicRead,
      createdBy: googleSheets.createdBy,
      createdByName: users.namaLengkap,
      createdAt: googleSheets.createdAt,
      isManaged: googleSheets.isManaged,
    })
    .from(googleSheets)
    .leftJoin(users, eq(googleSheets.createdBy, users.id))
    .orderBy(desc(googleSheets.createdAt));

  if (rows.length === 0) {
    return { sheets: [], canCreate: ctx.canManageGlobal, isGoogleAuthorized };
  }

  const sheetIds = rows.map((r) => r.id);
  const accessRows = await db
    .select()
    .from(googleSheetAccess)
    .where(inArray(googleSheetAccess.sheetRecordId, sheetIds));

  const visible: GoogleSheetItemDTO[] = [];
  for (const row of rows) {
    const rules = accessRows.filter((a) => a.sheetRecordId === row.id);
    const matchingRules = rules.filter(
      (a) =>
        (a.targetType === "user" && a.targetId === ctx.userId) ||
        (a.targetType === "divisi" &&
          ctx.userDivisiId !== null &&
          a.targetId === ctx.userDivisiId),
    );

    const isOwner = row.createdBy === ctx.userId;
    const hasAccess =
      ctx.canManageGlobal ||
      isOwner ||
      row.isPublicRead ||
      matchingRules.length > 0;

    if (!hasAccess) continue;

    const canManage =
      ctx.canManageGlobal ||
      isOwner ||
      matchingRules.some((r) => r.permission === "manage");

    visible.push({
      id: row.id,
      spreadsheetId: row.spreadsheetId,
      title: row.title,
      description: row.description,
      sheetUrl: row.sheetUrl,
      isPublicRead: row.isPublicRead,
      createdBy: row.createdBy,
      createdByName: row.createdByName ?? "Sistem",
      createdAt: row.createdAt.toISOString(),
      canManage,
      isManaged: row.isManaged,
    });
  }

  return {
    sheets: visible,
    canCreate: ctx.canManageGlobal,
    isGoogleAuthorized,
  };
}

export async function getGoogleSheetById(id: string): Promise<GoogleSheetItemDTO | null> {
  const { sheets } = await listGoogleSheets();
  return sheets.find((s) => s.id === id) ?? null;
}

const createSheetSchema = z.object({
  mode: z.enum(["link", "create"]),
  title: z.string().trim().min(1, "Judul wajib diisi").max(255),
  description: z.string().trim().max(500).optional(),
  urlOrId: z.string().trim().optional(),
  isPublicRead: z.boolean().default(true),
});

export async function createOrLinkGoogleSheet(
  input: z.infer<typeof createSheetSchema>,
) {
  const ctx = await requireSheetsUser();
  if (!ctx.canManageGlobal) {
    throw new Error("Anda tidak memiliki izin menambahkan Google Sheet.");
  }
  const parsed = createSheetSchema.parse(input);

  let spreadsheetId = "";
  let sheetUrl = "";

  if (parsed.mode === "link") {
    const extracted = parseSpreadsheetId(parsed.urlOrId ?? "");
    if (!extracted) {
      throw new Error("URL atau Spreadsheet ID Google Sheets tidak valid.");
    }
    spreadsheetId = extracted;
    sheetUrl = buildSpreadsheetDirectUrl(extracted);
  } else {
    const token = await getValidGoogleAccessToken();
    if (!token) {
      throw new Error(
        "Integrasi Google Sheets belum terhubung. Hubungkan terlebih dahulu di Pengaturan > Integrasi Google.",
      );
    }
    const createdRemote = await createGoogleSpreadsheetRemote({
      title: parsed.title,
      accessToken: token,
    });
    spreadsheetId = createdRemote.spreadsheetId;
    sheetUrl = createdRemote.spreadsheetUrl;
  }

  const [created] = await db
    .insert(googleSheets)
    .values({
      spreadsheetId,
      title: parsed.title,
      description: parsed.description || null,
      sheetUrl,
      isPublicRead: parsed.isPublicRead,
      isManaged: parsed.mode === "create",
      createdBy: ctx.userId,
    })
    .returning();

  const warning = created?.isManaged ? await syncSheetSharing(created.id) : null;

  revalidatePath("/google-sheets");
  return { sheet: created, warning };
}

/** Pemilik, pemegang izin "manage", atau sheets:manage. */
async function requireSheetManager(sheetRecordId: string) {
  const ctx = await requireSheetsUser();
  const [sheet] = await db
    .select({ createdBy: googleSheets.createdBy })
    .from(googleSheets)
    .where(eq(googleSheets.id, sheetRecordId))
    .limit(1);
  if (!sheet) throw new Error("Spreadsheet tidak ditemukan.");
  if (ctx.canManageGlobal || sheet.createdBy === ctx.userId) return;

  const rules = await db
    .select()
    .from(googleSheetAccess)
    .where(eq(googleSheetAccess.sheetRecordId, sheetRecordId));
  const canManage = rules.some(
    (r) =>
      r.permission === "manage" &&
      ((r.targetType === "user" && r.targetId === ctx.userId) ||
        (r.targetType === "divisi" && r.targetId === ctx.userDivisiId)),
  );
  if (!canManage) throw new Error("Anda tidak memiliki izin mengelola spreadsheet ini.");
}

export async function getGoogleSheetAccessRules(
  sheetRecordId: string,
): Promise<SheetAccessRuleDTO[]> {
  await requireSheetManager(sheetRecordId);
  const rules = await db
    .select()
    .from(googleSheetAccess)
    .where(eq(googleSheetAccess.sheetRecordId, sheetRecordId));

  if (rules.length === 0) return [];

  const divisiIds = rules
    .filter((r) => r.targetType === "divisi")
    .map((r) => Number(r.targetId))
    .filter((n) => !Number.isNaN(n));
  const userIds = rules.filter((r) => r.targetType === "user").map((r) => r.targetId);

  const divisiMap = new Map<string, string>();
  if (divisiIds.length > 0) {
    const rows = await db
      .select({ id: divisi.id, nama: divisi.nama })
      .from(divisi)
      .where(inArray(divisi.id, divisiIds));
    for (const r of rows) divisiMap.set(String(r.id), r.nama);
  }

  const userMap = new Map<string, string>();
  if (userIds.length > 0) {
    const rows = await db
      .select({ id: users.id, namaLengkap: users.namaLengkap })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const r of rows) userMap.set(r.id, r.namaLengkap);
  }

  return rules.map((r) => ({
    id: r.id,
    targetType: r.targetType as "divisi" | "user",
    targetId: r.targetId,
    targetLabel:
      r.targetType === "divisi"
        ? divisiMap.get(r.targetId) ?? `Divisi #${r.targetId}`
        : userMap.get(r.targetId) ?? "Pegawai",
    permission: r.permission as "manage" | "view",
  }));
}

export async function updateGoogleSheetAccess(input: {
  sheetRecordId: string;
  isPublicRead: boolean;
  rules: Array<{
    targetType: "divisi" | "user";
    targetId: string;
    permission: "manage" | "view";
  }>;
}) {
  await requireSheetManager(input.sheetRecordId);

  await db
    .update(googleSheets)
    .set({ isPublicRead: input.isPublicRead, updatedAt: new Date() })
    .where(eq(googleSheets.id, input.sheetRecordId));

  await db
    .delete(googleSheetAccess)
    .where(eq(googleSheetAccess.sheetRecordId, input.sheetRecordId));

  if (input.rules.length > 0) {
    await db.insert(googleSheetAccess).values(
      input.rules.map((r) => ({
        sheetRecordId: input.sheetRecordId,
        targetType: r.targetType,
        targetId: r.targetId,
        permission: r.permission,
      })),
    );
  }

  const warning = await syncSheetSharing(input.sheetRecordId);

  revalidatePath("/google-sheets");
  return { warning };
}

export async function deleteGoogleSheetRecord(id: string) {
  await requireSheetManager(id);
  // Cabut akses di Google sebelum record hilang.
  const warning = await syncSheetSharing(id, { revokeAll: true });
  await db.delete(googleSheets).where(eq(googleSheets.id, id));
  revalidatePath("/google-sheets");
  return { warning };
}
