"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { projects } from "@/server/db/schema";
import { env } from "@/lib/env";
import { semnasEventSnapshotSchema } from "@/lib/semnas-webhook";
import { syncProjectFromSemnasSnapshot } from "@/server/lib/semnas-sync";
import { invalidateAgendaAndProjectsFromAction } from "@/server/lib/dashboard-cache-invalidation";
import { requireCapability } from "@/server/actions/auth";
import {
  isAdminSession,
  requireProjectMember,
  uuidSchema,
} from "./_project-shared";

function ensureSemnasApiConfigured() {
  if (!env.SEMNAS_API_BASE_URL || !env.SEMNAS_INTERNAL_API_KEY) {
    throw new Error(
      "Integrasi Semnas belum dikonfigurasi (SEMNAS_API_BASE_URL / SEMNAS_INTERNAL_API_KEY kosong).",
    );
  }
}

export async function syncSingleProjectFromSemnas(projectId: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const parsedId = uuidSchema.parse(projectId);
  const { session } = await requireProjectMember(parsedId);

  try {
    ensureSemnasApiConfigured();

    const [project] = await db
      .select({ semnasEventId: projects.semnasEventId })
      .from(projects)
      .where(eq(projects.id, parsedId))
      .limit(1);

    if (!project?.semnasEventId) {
      return {
        ok: false,
        message: "Project ini tidak terhubung ke event Semnas JKT.",
      };
    }

    const res = await fetch(
      `${env.SEMNAS_API_BASE_URL}/api/internal/events/${project.semnasEventId}`,
      {
        method: "GET",
        headers: {
          "X-API-Key": env.SEMNAS_INTERNAL_API_KEY,
        },
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return {
        ok: false,
        message: `Gagal mengambil data dari Semnas (HTTP ${res.status}).`,
      };
    }

    const body = (await res.json()) as { ok?: boolean; event?: unknown };
    const validated = semnasEventSnapshotSchema.safeParse(body.event);
    if (!validated.success) {
      return {
        ok: false,
        message: "Format respons dari Semnas tidak valid.",
      };
    }

    try {
      await syncProjectFromSemnasSnapshot(validated.data, {
        actorUserId: session.user.id,
        source: "manual_sync",
      });
    } finally {
      invalidateAgendaAndProjectsFromAction();
    }

    revalidatePath("/projects");
    revalidatePath(`/projects/${parsedId}`);

    return {
      ok: true,
      message: "Data event & statistik berhasil disinkronkan dari Semnas JKT.",
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat sinkronisasi dengan Semnas JKT.",
    };
  }
}

export async function syncAllEventsFromSemnas(): Promise<{
  ok: boolean;
  message: string;
  created?: number;
  updated?: number;
}> {
  const session = await requireCapability("projects:view");
  if (!isAdminSession(session)) {
    return {
      ok: false,
      message: "Hanya admin yang dapat menjalankan sinkronisasi massal dari Semnas.",
    };
  }

  try {
    ensureSemnasApiConfigured();

    const res = await fetch(`${env.SEMNAS_API_BASE_URL}/api/internal/events?limit=50`, {
      method: "GET",
      headers: {
        "X-API-Key": env.SEMNAS_INTERNAL_API_KEY,
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        message: `Gagal mengambil daftar event dari Semnas (HTTP ${res.status}).`,
      };
    }

    const body = (await res.json()) as { ok?: boolean; events?: unknown[] };
    const rawEvents = Array.isArray(body.events) ? body.events : [];

    let created = 0;
    let updated = 0;

    try {
      for (const raw of rawEvents) {
        const validated = semnasEventSnapshotSchema.safeParse(raw);
        if (!validated.success) continue;

        const result = await syncProjectFromSemnasSnapshot(validated.data, {
          actorUserId: session.user.id,
          source: "manual_sync",
        });
        if (result.action === "created") created++;
        else if (result.action === "updated") updated++;
      }
    } finally {
      invalidateAgendaAndProjectsFromAction();
    }

    revalidatePath("/projects");

    return {
      ok: true,
      created,
      updated,
      message: `Sinkronisasi selesai: ${created} project baru dibuat, ${updated} project diperbarui.`,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat sinkronisasi dengan Semnas JKT.",
    };
  }
}
