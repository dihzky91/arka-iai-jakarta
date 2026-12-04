"use server";

import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStorageProvider } from "@/lib/storage";
import { prepareUploadPayload, sanitizeFileName } from "@/lib/storage/utils";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";
import {
  requireCapability,
  requirePermission,
} from "@/server/actions/auth";
// requireCapability tetap dipakai untuk fallback pembacaan data keuangan.
import { db } from "@/server/db";
import {
  honorariumAuditLogs,
  honorariumBatches,
  honorariumPaymentProofs,
  honorariumPayments,
  users,
} from "@/server/db/schema";
import { uploadPaymentProofSchema } from "./honorarium-utils";

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type HonorariumPaymentProofRow = {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
  uploadedBy: string;
  uploaderName: string | null;
  uploadedAt: Date;
};

// ─── FUNCTIONS ────────────────────────────────────────────────────────────────

export async function listHonorariumPaymentProofs(
  batchId: string,
): Promise<HonorariumPaymentProofRow[]> {
  await requirePermission("honorarium", "view")
    .catch(() => requirePermission("jadwalPelatihan", "view"))
    .catch(() => requireCapability("keuangan:view"));

  const rows = await db
    .select({
      id: honorariumPaymentProofs.id,
      fileName: honorariumPaymentProofs.fileName,
      fileUrl: honorariumPaymentProofs.fileUrl,
      fileSize: honorariumPaymentProofs.fileSize,
      mimeType: honorariumPaymentProofs.mimeType,
      uploadedBy: honorariumPaymentProofs.uploadedBy,
      uploaderName: users.namaLengkap,
      uploadedAt: honorariumPaymentProofs.uploadedAt,
    })
    .from(honorariumPaymentProofs)
    .leftJoin(users, eq(honorariumPaymentProofs.uploadedBy, users.id))
    .where(eq(honorariumPaymentProofs.batchId, batchId))
    .orderBy(desc(honorariumPaymentProofs.uploadedAt));

  return rows.map((row) => ({
    ...row,
    fileSize: Number(row.fileSize) || 0,
  }));
}

export async function uploadHonorariumPaymentProof(
  data: z.infer<typeof uploadPaymentProofSchema>,
) {
  const session = await requirePermission("honorarium", "pay");
  enforceUploadRateLimit(session.user.id);
  const parsed = uploadPaymentProofSchema.parse(data);

  const [batch] = await db
    .select({
      id: honorariumBatches.id,
      status: honorariumBatches.status,
    })
    .from(honorariumBatches)
    .where(eq(honorariumBatches.id, parsed.batchId))
    .limit(1);

  if (!batch) throw new Error("Batch honorarium tidak ditemukan.");
  if (!["diproses_keuangan", "dibayar", "locked"].includes(batch.status)) {
    throw new Error(
      "Upload bukti pembayaran hanya diizinkan saat batch diproses/dibayar/locked.",
    );
  }

  if (parsed.paymentId) {
    const [payment] = await db
      .select({
        id: honorariumPayments.id,
        batchId: honorariumPayments.batchId,
      })
      .from(honorariumPayments)
      .where(eq(honorariumPayments.id, parsed.paymentId))
      .limit(1);
    if (!payment || payment.batchId !== parsed.batchId) {
      throw new Error("Transfer tidak ditemukan pada batch ini.");
    }
  }

  let uploadedFileName: string;
  let uploadedUrl: string;
  let uploadedKey: string | null;
  let uploadedSize: number;
  let uploadedMimeType: string;

  if (parsed.preUploaded) {
    if (!parsed.preUploaded.url.includes(`/honorarium/payment-proofs/${parsed.batchId}/`)) {
      throw new Error("Path bukti pembayaran tidak valid.");
    }
    uploadedFileName = sanitizeFileName(parsed.fileName);
    uploadedUrl = parsed.preUploaded.url;
    uploadedKey = parsed.preUploaded.key;
    uploadedSize = parsed.preUploaded.size;
    uploadedMimeType = parsed.contentType;
  } else {
    const prepared = prepareUploadPayload({
      fileName: parsed.fileName,
      contentType: parsed.contentType,
      dataUrl: parsed.dataUrl!,
    });

    const storage = getStorageProvider();
    const uploaded = await storage.upload({
      body: prepared.body,
      fileName: prepared.fileName,
      contentType: prepared.contentType,
      folder: `honorarium/payment-proofs/${parsed.batchId}`,
    });

    uploadedFileName = uploaded.fileName || prepared.fileName;
    uploadedUrl = uploaded.url;
    uploadedKey = uploaded.key ?? null;
    uploadedSize = uploaded.size ?? prepared.size;
    uploadedMimeType = uploaded.contentType || prepared.contentType;
  }

  const id = nanoid();
  await db.insert(honorariumPaymentProofs).values({
    id,
    batchId: parsed.batchId,
    fileName: uploadedFileName,
    fileUrl: uploadedUrl,
    storageKey: uploadedKey,
    fileSize: uploadedSize,
    mimeType: uploadedMimeType,
    uploadedBy: session.user.id,
  });

  if (parsed.paymentId) {
    await db
      .update(honorariumPayments)
      .set({ proofId: id })
      .where(eq(honorariumPayments.id, parsed.paymentId));
  }

  await db.insert(honorariumAuditLogs).values({
    id: nanoid(),
    batchId: parsed.batchId,
    actorId: session.user.id,
    action: "payment_proof_uploaded",
    payload: {
      paymentProofId: id,
      paymentId: parsed.paymentId ?? null,
      fileName: uploadedFileName,
      fileUrl: uploadedUrl,
    },
  });

  revalidatePath(`/keuangan/honorarium/pengajuan/${parsed.batchId}`);
  revalidatePath(`/keuangan/honorarium/${parsed.batchId}`);

  return {
    ok: true as const,
    data: {
      id,
      fileName: uploadedFileName,
      fileUrl: uploadedUrl,
      fileSize: uploadedSize,
      mimeType: uploadedMimeType,
    },
  };
}
