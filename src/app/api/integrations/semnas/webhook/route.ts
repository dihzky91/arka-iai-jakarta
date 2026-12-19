import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { semnasWebhookLogs } from "@/server/db/schema";
import { env } from "@/lib/env";
import {
  semnasWebhookEnvelopeSchema,
  verifySemnasWebhookSignature,
} from "@/lib/semnas-webhook";
import { invalidateAgendaAndProjectsFromRoute } from "@/server/lib/dashboard-cache-invalidation";
import {
  cancelProjectFromSemnasDeleted,
  syncProjectFromSemnasSnapshot,
} from "@/server/lib/semnas-sync";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-semnas-signature");
  const timestamp = request.headers.get("x-semnas-timestamp");

  const sigCheck = verifySemnasWebhookSignature({
    secret: env.SEMNAS_WEBHOOK_SECRET,
    timestamp,
    signature,
    rawBody,
  });

  if (!sigCheck.ok) {
    return NextResponse.json(
      { ok: false, error: sigCheck.reason },
      { status: 401 },
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const parsed = semnasWebhookEnvelopeSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: "Invalid webhook payload",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const envelope = parsed.data;
  const deliveryId =
    request.headers.get("x-semnas-delivery-id")?.trim() || envelope.deliveryId;

  // Idempotency check
  const [existingLog] = await db
    .select({
      id: semnasWebhookLogs.id,
      projectId: semnasWebhookLogs.projectId,
      status: semnasWebhookLogs.status,
    })
    .from(semnasWebhookLogs)
    .where(eq(semnasWebhookLogs.deliveryId, deliveryId))
    .limit(1);

  if (existingLog && existingLog.status === "processed") {
    return NextResponse.json({
      ok: true,
      projectId: existingLog.projectId,
      action: "duplicate",
    });
  }

  try {
    let projectId: string | null = null;
    let action: string = "ignored";

    // Mutasi dapat berhasil sebagian sebelum melempar error, jadi cache dibersihkan di finally
    // kecuali sinkronisasi memang tidak menulis apa pun ("ignored").
    let mutated = true;
    try {
      if (envelope.eventType === "event.deleted") {
        const res = await cancelProjectFromSemnasDeleted(envelope.data);
        projectId = res?.projectId ?? null;
        action = res?.action ?? "ignored";
      } else {
        const res = await syncProjectFromSemnasSnapshot(envelope.data, {
          source: "webhook",
        });
        projectId = res.projectId;
        action = res.action;
      }
      if (action === "ignored") mutated = false;
    } finally {
      if (mutated) invalidateAgendaAndProjectsFromRoute();
    }

    await db
      .insert(semnasWebhookLogs)
      .values({
        deliveryId,
        eventType: envelope.eventType,
        semnasEventId: envelope.data.id,
        projectId,
        status: "processed",
        payload: envelope,
      })
      .onConflictDoUpdate({
        target: semnasWebhookLogs.deliveryId,
        set: {
          projectId,
          status: "processed",
          errorMessage: null,
          payload: envelope,
          receivedAt: new Date(),
        },
      });

    revalidatePath("/projects");
    if (projectId) {
      revalidatePath(`/projects/${projectId}`);
    }

    return NextResponse.json({ ok: true, projectId, action });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[semnas-webhook] Processing failed:", error);

    await db
      .insert(semnasWebhookLogs)
      .values({
        deliveryId,
        eventType: envelope.eventType,
        semnasEventId: envelope.data.id,
        status: "failed",
        errorMessage,
        payload: envelope,
      })
      .onConflictDoUpdate({
        target: semnasWebhookLogs.deliveryId,
        set: {
          status: "failed",
          errorMessage,
          receivedAt: new Date(),
        },
      });

    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
