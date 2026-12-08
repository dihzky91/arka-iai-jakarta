import "server-only";

import { db } from "@/server/db";
import { notifications, users, type Notification } from "@/server/db/schema";
import { and, eq, inArray, lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { checkNotificationPreference } from "@/server/lib/notification-preferences";
import { sendTemplatedEmail } from "@/lib/email/template-engine";
import { sendEmail } from "@/lib/email";
import { APP_TIME_ZONE, parseIsoDateInJakarta } from "@/lib/utils";

export interface NotificationInput {
  userId: string;
  type: typeof notifications.$inferInsert.type;
  title: string;
  message: string;
  entitasType?: string;
  entitasId?: string;
}

/**
 * @internal — hanya boleh dipanggil dari server action lain, bukan dari client.
 * Tidak ada auth check karena ini helper internal yang dipanggil setelah
 * action pemanggil sudah melakukan permission check sendiri.
 */
export async function createNotification(input: NotificationInput): Promise<Notification> {
  const result = await db
    .insert(notifications)
    .values({
      id: nanoid(),
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entitasType: input.entitasType ?? null,
      entitasId: input.entitasId ?? null,
      isRead: false,
      isEmailSent: false,
    })
    .returning();

  if (!result[0]) {
    throw new Error("Failed to create notification");
  }

  revalidatePath("/dashboard");
  revalidatePath("/notifikasi");
  return result[0];
}

export async function pruneOldNotifications(daysOld = 90): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysOld);

  const result = await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.isRead, true),
        lt(notifications.createdAt, cutoff)
      )
    )
    .returning({ id: notifications.id });

  return result.length;
}

/** @internal */
export async function notifyDisposisiBaru(
  kepadaUserId: string,
  dariNama: string,
  suratPerihal: string,
  disposisiId: string
): Promise<void> {
  const pref = await checkNotificationPreference(kepadaUserId, "disposisi_baru");
  if (!pref.inApp) return;

  await createNotification({
    userId: kepadaUserId,
    type: "disposisi_baru",
    title: "Disposisi Baru",
    message: `**${dariNama}** mengirim disposisi untuk surat **${suratPerihal}**`,
    entitasType: "disposisi",
    entitasId: disposisiId,
  });
}

/** @internal */
export async function notifyDisposisiDeadline(
  userId: string,
  suratPerihal: string,
  batasWaktu: Date,
  disposisiId: string
): Promise<void> {
  const pref = await checkNotificationPreference(userId, "disposisi_deadline");
  if (!pref.inApp) return;

  const daysLeft = Math.ceil(
    (batasWaktu.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
  );

  await createNotification({
    userId,
    type: "disposisi_deadline",
    title: "Deadline Disposisi Mendekati",
    message: `Disposisi **"${suratPerihal}"** akan berakhir dalam **${daysLeft} hari**`,
    entitasType: "disposisi",
    entitasId: disposisiId,
  });
}

/** @internal */
export async function notifySuratKeluarApproval(
  pejabatUserId: string,
  pengirimNama: string,
  perihal: string,
  suratId: string,
  prosesViaSimpeg = false,
  tujuan?: string | null,
): Promise<void> {
  const pref = await checkNotificationPreference(pejabatUserId, "surat_keluar_approval");

  if (pref.inApp) {
    await createNotification({
      userId: pejabatUserId,
      type: "surat_keluar_approval",
      title: "Persetujuan Surat Keluar",
      message: `**${pengirimNama}** meminta persetujuan surat **${perihal}**`,
      entitasType: "surat_keluar",
      entitasId: suratId,
    });
  }

  if (pref.email && !prosesViaSimpeg) {
    const [pejabat] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, pejabatUserId))
      .limit(1);

    if (pejabat?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      void sendTemplatedEmail("surat_keluar_review", {
        to: pejabat.email,
        toName: pejabat.namaLengkap,
        variables: {
          "recipient.nama": pejabat.namaLengkap,
          "surat.pengirim": pengirimNama,
          "surat.perihal": perihal,
          "surat.tujuan": tujuan ?? "",
          "surat.review_url": `${appUrl}/surat-keluar/review/${suratId}`,
        },
      });
    }
  }
}

/** @internal */
export async function notifySuratKeluarRevisi(
  creatorUserId: string,
  pejabatNama: string,
  perihal: string,
  catatan: string,
  suratId: string
): Promise<void> {
  const pref = await checkNotificationPreference(creatorUserId, "surat_keluar_revisi");

  if (pref.inApp) {
    await createNotification({
      userId: creatorUserId,
      type: "surat_keluar_revisi",
      title: "Revisi Surat Keluar Diperlukan",
      message: `**${pejabatNama}** meminta revisi **"${perihal}"** — ${catatan}`,
      entitasType: "surat_keluar",
      entitasId: suratId,
    });
  }

  if (pref.email) {
    const [creator] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, creatorUserId))
      .limit(1);

    if (creator?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      void sendTemplatedEmail("surat_keluar_revisi", {
        to: creator.email,
        toName: creator.namaLengkap,
        variables: {
          "recipient.nama": creator.namaLengkap,
          "pejabat.nama": pejabatNama,
          "surat.perihal": perihal,
          "catatan.revisi": catatan,
          "surat.url": `${appUrl}/surat-keluar`,
        },
      });
    }
  }
}

/** @internal */
export async function notifySuratKeluarSelesai(
  creatorUserId: string,
  perihal: string,
  nomorSurat: string | null,
  suratId: string
): Promise<void> {
  const pref = await checkNotificationPreference(creatorUserId, "surat_keluar_selesai");

  if (pref.inApp) {
    await createNotification({
      userId: creatorUserId,
      type: "surat_keluar_selesai",
      title: "Surat Keluar Selesai",
      message: `Surat **"${perihal}"** telah selesai${nomorSurat ? ` dengan nomor **${nomorSurat}**` : ""}`,
      entitasType: "surat_keluar",
      entitasId: suratId,
    });
  }

  if (pref.email) {
    const [creator] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, creatorUserId))
      .limit(1);

    if (creator?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      void sendTemplatedEmail("surat_keluar_selesai", {
        to: creator.email,
        toName: creator.namaLengkap,
        variables: {
          "recipient.nama": creator.namaLengkap,
          "surat.perihal": perihal,
          "surat.nomor": nomorSurat ?? "",
          "surat.url": `${appUrl}/surat-keluar`,
        },
      });
    }
  }
}

/** @internal */
export async function notifySuratMasukBaru(
  suratPerihal: string,
  pengirim: string,
  suratMasukId: string
): Promise<void> {
  const recipients = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.isActive, true),
        inArray(users.role, ["admin", "pejabat"])
      )
    );

  for (const recipient of recipients) {
    const pref = await checkNotificationPreference(recipient.id, "surat_masuk_baru");
    if (!pref.inApp) continue;

    await createNotification({
      userId: recipient.id,
      type: "surat_masuk_baru",
      title: "Surat Masuk Baru",
      message: `Surat masuk **"${suratPerihal}"** dari **${pengirim}**`,
      entitasType: "surat_masuk",
      entitasId: suratMasukId,
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTanggalIndo(isoDate: string): string {
  try {
    return parseIsoDateInJakarta(isoDate).toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: APP_TIME_ZONE,
    });
  } catch {
    return isoDate;
  }
}

/** @internal */
export async function notifyPenugasanPengawas(params: {
  userId: string;
  action: "assigned" | "unassigned";
  role: "pengawas" | "admin_jaga";
  mataPelajaran: string[];
  namaKelas: string;
  tanggal: string;
  jamMulai?: string | null;
  jamSelesai?: string | null;
  entitasType: "jadwal_ujian" | "jadwal_admin_jaga" | "kalender";
  entitasId: string;
}): Promise<void> {
  const pref = await checkNotificationPreference(params.userId, "system");
  if (!pref.inApp && !pref.email) return;

  const roleLabel = params.role === "pengawas" ? "Pengawas Ujian" : "Admin Jaga";
  const materiText = params.mataPelajaran.filter(Boolean).join(", ") || "Ujian";
  const tanggalText = formatTanggalIndo(params.tanggal);
  const waktuText =
    params.jamMulai && params.jamSelesai
      ? `${params.jamMulai}–${params.jamSelesai} WIB`
      : params.jamMulai
        ? `${params.jamMulai} WIB`
        : "";

  const title =
    params.action === "assigned"
      ? `Penugasan ${roleLabel}`
      : `Pembatalan Penugasan ${roleLabel}`;

  const waktuSuffix = waktuText ? ` pukul **${waktuText}**` : "";
  const kelasSuffix = params.namaKelas ? ` (${params.namaKelas})` : "";
  const message =
    params.action === "assigned"
      ? `Anda ditugaskan sebagai **${roleLabel}** untuk **${materiText}**${kelasSuffix} pada **${tanggalText}**${waktuSuffix}.`
      : `Penugasan Anda sebagai **${roleLabel}** untuk **${materiText}**${kelasSuffix} pada **${tanggalText}**${waktuSuffix} telah dibatalkan.`;

  if (pref.inApp) {
    await createNotification({
      userId: params.userId,
      type: "system",
      title,
      message,
      entitasType: params.entitasType,
      entitasId: params.entitasId,
    });
  }

  if (pref.email) {
    const [recipient] = await db
      .select({ email: users.email, namaLengkap: users.namaLengkap })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1);

    if (recipient?.email) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      const targetPath =
        params.entitasType === "jadwal_ujian"
          ? `/jadwal-ujian/${params.entitasId}`
          : params.entitasType === "jadwal_admin_jaga"
            ? "/jadwal-ujian/admin-jaga"
            : "/kalender";
      const targetUrl = `${appUrl}${targetPath}`;
      const plainSummary =
        params.action === "assigned"
          ? `Anda ditugaskan sebagai ${roleLabel} untuk ${materiText}${kelasSuffix} pada ${tanggalText}${waktuText ? ` pukul ${waktuText}` : ""}.`
          : `Penugasan Anda sebagai ${roleLabel} untuk ${materiText}${kelasSuffix} pada ${tanggalText}${waktuText ? ` pukul ${waktuText}` : ""} telah dibatalkan.`;

      const html = `
        <div style="font-family: sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px;">
          <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(title)}</h2>
          <p>Halo ${escapeHtml(recipient.namaLengkap)},</p>
          <p>${escapeHtml(plainSummary)}</p>
          <table style="border-collapse: collapse; margin: 16px 0; font-size: 14px;">
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Peran</td><td><strong>${escapeHtml(roleLabel)}</strong></td></tr>
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Materi</td><td>${escapeHtml(materiText)}</td></tr>
            ${params.namaKelas ? `<tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Kelas</td><td>${escapeHtml(params.namaKelas)}</td></tr>` : ""}
            <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Tanggal</td><td>${escapeHtml(tanggalText)}</td></tr>
            ${waktuText ? `<tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Waktu</td><td>${escapeHtml(waktuText)}</td></tr>` : ""}
          </table>
          ${appUrl ? `<p><a href="${escapeHtml(targetUrl)}" style="display: inline-block; padding: 10px 16px; background: #0f172a; color: #ffffff; text-decoration: none; border-radius: 6px;">Lihat Jadwal</a></p>` : ""}
        </div>
      `;

      void sendEmail({
        to: recipient.email,
        toName: recipient.namaLengkap,
        subject: `[ARKA] ${title} — ${materiText}`,
        htmlBody: html,
        textBody: `${plainSummary}${appUrl ? `\n\nLihat jadwal: ${targetUrl}` : ""}`,
      }).catch((err) => {
        console.error("[notifyPenugasanPengawas] gagal kirim email:", err);
      });
    }
  }
}

/** @internal */
export async function notifyPengajuanPenugasan(params: {
  recipientUserIds: string[];
  title: string;
  message: string;
  penugasanId: string;
  kode: string;
}): Promise<void> {
  const uniqueIds = [...new Set(params.recipientUserIds.filter(Boolean))];
  if (uniqueIds.length === 0) return;

  for (const userId of uniqueIds) {
    const pref = await checkNotificationPreference(userId, "system");
    if (!pref.inApp && !pref.email) continue;

    if (pref.inApp) {
      await createNotification({
        userId,
        type: "system",
        title: params.title,
        message: params.message,
        entitasType: "pengajuan_penugasan",
        entitasId: params.penugasanId,
      });
    }

    if (pref.email) {
      const [recipient] = await db
        .select({ email: users.email, namaLengkap: users.namaLengkap })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (recipient?.email) {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
        const targetUrl = `${appUrl}/lembur?highlight=${encodeURIComponent(params.penugasanId)}`;
        const plainMsg = params.message.replace(/\*\*/g, "");
        const html = `
          <div style="font-family: sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px;">
            <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(params.title)}</h2>
            <p>Halo ${escapeHtml(recipient.namaLengkap)},</p>
            <p>${escapeHtml(plainMsg)}</p>
            <p style="font-size: 13px; color: #6b7280;">Kode Pengajuan: <strong>${escapeHtml(params.kode)}</strong></p>
            ${appUrl ? `<p><a href="${escapeHtml(targetUrl)}" style="display: inline-block; padding: 10px 16px; background: #0f172a; color: #ffffff; text-decoration: none; border-radius: 6px;">Buka Halaman Penugasan</a></p>` : ""}
          </div>
        `;
        void sendEmail({
          to: recipient.email,
          toName: recipient.namaLengkap,
          subject: `[ARKA] ${params.title} (${params.kode})`,
          htmlBody: html,
          textBody: `${plainMsg}\nKode: ${params.kode}${appUrl ? `\n\nLihat detail: ${targetUrl}` : ""}`,
        }).catch((err) => {
          console.error("[notifyPengajuanPenugasan] gagal kirim email:", err);
        });
      }
    }
  }
}
