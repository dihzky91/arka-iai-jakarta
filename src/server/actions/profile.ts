"use server";

import { cache } from "react";
import { eq } from "drizzle-orm";
import { revalidatePath, unstable_cache, updateTag } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { writeAuditLog } from "@/server/lib/audit";
import { users } from "@/server/db/schema";
import { requireSession } from "./auth";
import { getStorageProvider } from "@/lib/storage";
import { env } from "@/lib/env";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

const USER_AVATAR_TAG = "user-avatar";

const cachedGetUserAvatarUrl = unstable_cache(
  async (userId: string): Promise<string | null> => {
    const [row] = await db
      .select({ avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row?.avatarUrl ?? null;
  },
  ["user-avatar"],
  { tags: [USER_AVATAR_TAG], revalidate: 3600 },
);

export const getMyAvatarUrl = cache(async (): Promise<string | null> => {
  const session = await requireSession();
  return cachedGetUserAvatarUrl(session.user.id);
});

export type ProfileRow = {
  id: string;
  namaLengkap: string;
  email: string;
  emailPribadi: string | null;
  noHp: string | null;
  jabatan: string | null;
  avatarUrl: string | null;
  role: string | null;
};

export async function getMyProfile(): Promise<ProfileRow | null> {
  const session = await requireSession();
  const [row] = await db
    .select({
      id: users.id,
      namaLengkap: users.namaLengkap,
      email: users.email,
      emailPribadi: users.emailPribadi,
      noHp: users.noHp,
      jabatan: users.jabatan,
      avatarUrl: users.avatarUrl,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);
  return row ?? null;
}

const profileUpdateSchema = z.object({
  namaLengkap: z
    .string()
    .trim()
    .min(2, "Nama minimal 2 karakter")
    .max(100, "Nama maksimal 100 karakter")
    .optional()
    .or(z.literal("")),
  emailPribadi: z
    .string()
    .trim()
    .email("Email pribadi tidak valid")
    .optional()
    .or(z.literal("")),
  noHp: z
    .string()
    .trim()
    .max(20, "Maksimal 20 karakter")
    .optional()
    .or(z.literal("")),
});

const ALLOWED_AVATAR_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];

export async function updateMyProfile(formData: FormData) {
  const session = await requireSession();

  const parsed = profileUpdateSchema.safeParse({
    namaLengkap: formData.get("namaLengkap") ?? "",
    emailPribadi: formData.get("emailPribadi") ?? "",
    noHp: formData.get("noHp") ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data tidak valid.",
    };
  }

  let avatarUrl: string | undefined;
  const avatarFile = formData.get("avatar") as File | null;
  if (avatarFile && avatarFile.size > 0) {
    try {
      enforceUploadRateLimit(session.user.id);
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Terlalu banyak upload. Coba lagi sebentar.",
      };
    }

    const normalizedMime = avatarFile.type.trim().toLowerCase();
    if (!ALLOWED_AVATAR_TYPES.includes(normalizedMime)) {
      return {
        ok: false as const,
        error: "Format avatar tidak didukung. Gunakan PNG, JPG, atau WebP.",
      };
    }

    const maxBytes = env.STORAGE_MAX_FILE_MB * 1024 * 1024;
    if (avatarFile.size > maxBytes) {
      return {
        ok: false as const,
        error: `Avatar melebihi batas ${env.STORAGE_MAX_FILE_MB} MB.`,
      };
    }

    try {
      const storage = getStorageProvider();
      const contentType = normalizedMime === "image/jpg" ? "image/jpeg" : normalizedMime;
      const result = await storage.upload({
        body: Buffer.from(await avatarFile.arrayBuffer()),
        fileName: avatarFile.name || "avatar.webp",
        contentType,
        folder: "avatars",
        publicId: session.user.id,
      });
      // Tambahkan cache-buster untuk path internal (/api/files/...) agar browser
      // langsung memuat foto terbaru setelah upload ulang dengan publicId yang sama.
      avatarUrl = result.url.startsWith("/api/files/")
        ? `${result.url}?v=${Date.now()}`
        : result.url;
    } catch (err) {
      console.error("[updateMyProfile] Gagal upload avatar:", err);
      return {
        ok: false as const,
        error:
          err instanceof Error
            ? `Gagal mengunggah foto profil: ${err.message}`
            : "Gagal mengunggah foto profil. Silakan coba lagi.",
      };
    }
  }

  const namaLengkap = parsed.data.namaLengkap || undefined;

  await db
    .update(users)
    .set({
      ...(namaLengkap && { namaLengkap }),
      emailPribadi: parsed.data.emailPribadi || null,
      noHp: parsed.data.noHp || null,
      ...(avatarUrl !== undefined && { avatarUrl }),
      updatedAt: new Date(),
    })
    .where(eq(users.id, session.user.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "UPDATE_PROFILE",
    entitasType: "user",
    entitasId: session.user.id,
    detail: {
      namaLengkapChanged: !!namaLengkap,
      emailPribadiChanged: !!parsed.data.emailPribadi,
      noHpChanged: !!parsed.data.noHp,
      avatarChanged: !!avatarUrl,
    },
  });

  if (avatarUrl !== undefined) {
    updateTag(USER_AVATAR_TAG);
  }
  revalidatePath("/", "layout");
  revalidatePath("/pengaturan");
  revalidatePath("/profil");
  revalidatePath("/dashboard");
  revalidatePath("/projects");
  return { ok: true as const, avatarUrl };
}
