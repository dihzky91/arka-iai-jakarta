"use server";

import { and, asc, desc, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import {
  auditLog,
  classSessions,
  classTypes,
  jadwalUjian,
  kelasPelatihan,
  kelasUjian,
  programs,
  users,
  weekendBriefingAcks,
  weekendBriefingComments,
  weekendBriefings,
  weekendLogbookEntries,
} from "@/server/db/schema";
import { getCurrentUserAccess, requirePermission } from "@/server/actions/auth";
import {
  buildNotificationEventKey,
  emitNotification,
  emitNotificationBulk,
  revalidateNotificationPaths,
} from "@/server/lib/notifications";
import { writeAuditLog, writeAuditLogReturningId } from "@/server/lib/audit";
import { splitMentions } from "@/lib/mention-parser";
import {
  announcementHtmlToText,
  sanitizeAnnouncementHtml,
} from "@/lib/html/announcementHtml";
import { getStorageProvider } from "@/lib/storage";
import { parseDataUrl, sanitizeFileName } from "@/lib/storage/utils";
import { env } from "@/lib/env";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

// ─── TYPES & CONSTANTS ───────────────────────────────────────────────────────

export type LogbookKategori =
  | "lancar"
  | "teknis"
  | "pengajar"
  | "peserta"
  | "fasilitas"
  | "kelas_pengganti"
  | "lainnya";

export type LogbookStatus = "selesai" | "perlu_followup";

export type WeekendAutoSession = {
  id: string;
  source: "pelatihan" | "ujian";
  tanggal: string;
  jamMulai: string;
  jamSelesai: string;
  namaKelas: string;
  program: string;
  mode: string;
  lokasi: string | null;
  materi: string | null;
  isExamDay: boolean;
};

export type WeekendCommentRow = {
  id: string;
  briefingId: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  content: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type WeekendAckRow = {
  id: string;
  userId: string;
  userName: string;
  userAvatarUrl: string | null;
  note: string | null;
  acknowledgedAt: Date;
};

export type WeekendLogbookRow = {
  id: string;
  briefingId: string;
  eventDate: string;
  eventTime: string | null;
  lokasi: string | null;
  kelasNama: string | null;
  kategori: LogbookKategori;
  deskripsi: string;
  status: LogbookStatus;
  followupResolvedAt: Date | null;
  followupResolvedByName: string | null;
  followupResolutionNote: string | null;
  attachmentUrl: string | null;
  attachmentName: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Date;
};

export type WeekendAuditRow = {
  id: string;
  aksi: string;
  detail: string | null;
  userName: string;
  createdAt: Date;
};

export type WeekendBriefingListItem = {
  id: string;
  weekendStartDate: string;
  weekendEndDate: string;
  title: string;
  commentCount: number;
  logbookCount: number;
  openFollowupCount: number;
  ackCount: number;
};

export type WeekendStaffOption = {
  id: string;
  namaLengkap: string;
  avatarUrl: string | null;
};

export type WeekendBriefingWorkspace = {
  weekendStartDate: string;
  weekendEndDate: string;
  briefing: {
    id: string;
    title: string;
    summaryNote: string | null;
    picUserId: string | null;
    createdByName: string;
    updatedAt: Date;
  } | null;
  picUser: { id: string; namaLengkap: string } | null;
  defaultTitle: string;
  autoSessions: WeekendAutoSession[];
  locationSummary: Array<{ lokasi: string; totalKelas: number; onlineCount: number; offlineCount: number }>;
  comments: WeekendCommentRow[];
  acks: WeekendAckRow[];
  logbookEntries: WeekendLogbookRow[];
  activityLogs: WeekendAuditRow[];
  recentWeekends: WeekendBriefingListItem[];
  staffOptions: WeekendStaffOption[];
  currentUserId: string;
  canManage: boolean;
};

// ─── DATE HELPERS (ASIA/JAKARTA) ─────────────────────────────────────────────

function formatIsoDateUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return formatIsoDateUtc(dt);
}

function getTodayJakartaIso(): string {
  const now = new Date();
  const jakarta = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return formatIsoDateUtc(jakarta);
}

/**
 * Normalize any YYYY-MM-DD date to its Saturday–Sunday weekend pair.
 * Mon..Sat -> upcoming/same Saturday; Sun -> yesterday's Saturday.
 */
function normalizeToWeekendPair(inputIso?: string): { saturday: string; sunday: string } {
  const baseIso =
    inputIso && /^\d{4}-\d{2}-\d{2}$/.test(inputIso) ? inputIso : getTodayJakartaIso();
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const dow = dt.getUTCDay(); // 0=Sun, 6=Sat
  const offsetToSaturday = dow === 0 ? -1 : 6 - dow;
  const saturday = addDaysIso(baseIso, offsetToSaturday);
  const sunday = addDaysIso(saturday, 1);
  return { saturday, sunday };
}

const BULAN_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function buildDefaultWeekendTitle(saturday: string, sunday: string): string {
  const [sy, sm, sd] = saturday.split("-").map(Number);
  const [ey, em, ed] = sunday.split("-").map(Number);
  const sDay = String(sd).padStart(2, "0");
  const eDay = String(ed).padStart(2, "0");
  if (sy === ey && sm === em) {
    return `Catatan Admin Weekend (${sDay} & ${eDay} ${BULAN_ID[(sm ?? 1) - 1]} ${sy})`;
  }
  return `Catatan Admin Weekend (${sDay} ${BULAN_ID[(sm ?? 1) - 1]} & ${eDay} ${BULAN_ID[(em ?? 1) - 1]} ${ey})`;
}

async function ensureBriefingExists(
  saturday: string,
  sunday: string,
  userId: string,
  customTitle?: string,
) {
  const [existing] = await db
    .select()
    .from(weekendBriefings)
    .where(eq(weekendBriefings.weekendStartDate, saturday))
    .limit(1);

  if (existing) return existing;

  // Inherit default PIC from the most recent weekend briefing that had a PIC assigned
  const [latestWithPic] = await db
    .select({ picUserId: weekendBriefings.picUserId })
    .from(weekendBriefings)
    .where(isNotNull(weekendBriefings.picUserId))
    .orderBy(desc(weekendBriefings.weekendStartDate))
    .limit(1);

  const title = customTitle?.trim() || buildDefaultWeekendTitle(saturday, sunday);
  const [created] = await db
    .insert(weekendBriefings)
    .values({
      weekendStartDate: saturday,
      weekendEndDate: sunday,
      title,
      picUserId: latestWithPic?.picUserId ?? null,
      createdBy: userId,
      updatedBy: userId,
    })
    .returning();

  if (!created) throw new Error("Gagal membuat entri catatan weekend.");

  await writeAuditLog({
    userId,
    aksi: "WEEKEND_BRIEFING_CREATED",
    entitasType: "weekend_briefing",
    entitasId: created.id,
    detail: { message: `Membuat ${created.title}` },
  });

  return created;
}

// ─── QUERY: WORKSPACE ────────────────────────────────────────────────────────

export async function getWeekendBriefingWorkspace(
  weekendDateParam?: string,
): Promise<WeekendBriefingWorkspace> {
  const session = await requirePermission("jadwalUjian", "view");
  const access = await getCurrentUserAccess();
  const { saturday, sunday } = normalizeToWeekendPair(weekendDateParam);
  const defaultTitle = buildDefaultWeekendTitle(saturday, sunday);

  const canManage = Boolean(
    access?.isSuperAdmin ||
      access?.capabilities.includes("jadwal_ujian:manage"),
  );

  const [
    briefingRows,
    latestPicRow,
    trainingSessions,
    examSessions,
    recentBriefingsRaw,
    staffRows,
  ] = await Promise.all([
    db
      .select({
        id: weekendBriefings.id,
        title: weekendBriefings.title,
        summaryNote: weekendBriefings.summaryNote,
        picUserId: weekendBriefings.picUserId,
        updatedAt: weekendBriefings.updatedAt,
        createdByName: users.namaLengkap,
      })
      .from(weekendBriefings)
      .leftJoin(users, eq(weekendBriefings.createdBy, users.id))
      .where(eq(weekendBriefings.weekendStartDate, saturday))
      .limit(1),

    db
      .select({ picUserId: weekendBriefings.picUserId })
      .from(weekendBriefings)
      .where(isNotNull(weekendBriefings.picUserId))
      .orderBy(desc(weekendBriefings.weekendStartDate))
      .limit(1),

    db
      .select({
        id: classSessions.id,
        tanggal: classSessions.scheduledDate,
        jamMulai: classSessions.timeSlotStart,
        jamSelesai: classSessions.timeSlotEnd,
        materi: classSessions.materiName,
        isExamDay: classSessions.isExamDay,
        namaKelas: kelasPelatihan.namaKelas,
        mode: kelasPelatihan.mode,
        lokasi: kelasPelatihan.lokasi,
        programNama: programs.name,
        classTypeName: classTypes.name,
      })
      .from(classSessions)
      .innerJoin(kelasPelatihan, eq(classSessions.kelasId, kelasPelatihan.id))
      .leftJoin(programs, eq(kelasPelatihan.programId, programs.id))
      .leftJoin(classTypes, eq(kelasPelatihan.classTypeId, classTypes.id))
      .where(
        and(
          gte(classSessions.scheduledDate, saturday),
          lte(classSessions.scheduledDate, sunday),
          eq(classSessions.status, "scheduled"),
        ),
      )
      .orderBy(asc(classSessions.scheduledDate), asc(classSessions.timeSlotStart)),

    db
      .select({
        id: jadwalUjian.id,
        tanggal: jadwalUjian.tanggalUjian,
        jamMulai: jadwalUjian.jamMulai,
        jamSelesai: jadwalUjian.jamSelesai,
        mataPelajaran: jadwalUjian.mataPelajaran,
        namaKelas: kelasUjian.namaKelas,
        program: kelasUjian.program,
        mode: kelasUjian.mode,
        lokasi: kelasUjian.lokasi,
      })
      .from(jadwalUjian)
      .innerJoin(kelasUjian, eq(jadwalUjian.kelasId, kelasUjian.id))
      .where(
        and(
          gte(jadwalUjian.tanggalUjian, saturday),
          lte(jadwalUjian.tanggalUjian, sunday),
        ),
      )
      .orderBy(asc(jadwalUjian.tanggalUjian), asc(jadwalUjian.jamMulai)),

    db
      .select({
        id: weekendBriefings.id,
        weekendStartDate: weekendBriefings.weekendStartDate,
        weekendEndDate: weekendBriefings.weekendEndDate,
        title: weekendBriefings.title,
        commentCount: sql<number>`(select count(*)::int from weekend_briefing_comments c where c.briefing_id = ${weekendBriefings.id})`,
        logbookCount: sql<number>`(select count(*)::int from weekend_logbook_entries l where l.briefing_id = ${weekendBriefings.id})`,
        openFollowupCount: sql<number>`(select count(*)::int from weekend_logbook_entries l where l.briefing_id = ${weekendBriefings.id} and l.status = 'perlu_followup')`,
        ackCount: sql<number>`(select count(*)::int from weekend_briefing_acks a where a.briefing_id = ${weekendBriefings.id})`,
      })
      .from(weekendBriefings)
      .orderBy(desc(weekendBriefings.weekendStartDate))
      .limit(16),

    db
      .select({
        id: users.id,
        namaLengkap: users.namaLengkap,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.namaLengkap)),
  ]);

  const briefingRow = briefingRows[0] ?? null;

  let comments: WeekendCommentRow[] = [];
  let acks: WeekendAckRow[] = [];
  let logbookEntries: WeekendLogbookRow[] = [];
  let activityLogs: WeekendAuditRow[] = [];

  if (briefingRow) {
    const [commentRows, ackRows, logRows, auditRows] = await Promise.all([
      db
        .select({
          id: weekendBriefingComments.id,
          briefingId: weekendBriefingComments.briefingId,
          parentId: weekendBriefingComments.parentId,
          authorId: weekendBriefingComments.authorId,
          authorName: users.namaLengkap,
          authorAvatarUrl: users.avatarUrl,
          content: weekendBriefingComments.content,
          attachmentUrl: weekendBriefingComments.attachmentUrl,
          attachmentName: weekendBriefingComments.attachmentName,
          createdAt: weekendBriefingComments.createdAt,
          updatedAt: weekendBriefingComments.updatedAt,
        })
        .from(weekendBriefingComments)
        .leftJoin(users, eq(weekendBriefingComments.authorId, users.id))
        .where(eq(weekendBriefingComments.briefingId, briefingRow.id))
        .orderBy(desc(weekendBriefingComments.createdAt)),

      db
        .select({
          id: weekendBriefingAcks.id,
          userId: weekendBriefingAcks.userId,
          userName: users.namaLengkap,
          userAvatarUrl: users.avatarUrl,
          note: weekendBriefingAcks.note,
          acknowledgedAt: weekendBriefingAcks.acknowledgedAt,
        })
        .from(weekendBriefingAcks)
        .leftJoin(users, eq(weekendBriefingAcks.userId, users.id))
        .where(eq(weekendBriefingAcks.briefingId, briefingRow.id))
        .orderBy(desc(weekendBriefingAcks.acknowledgedAt)),

      db
        .select({
          id: weekendLogbookEntries.id,
          briefingId: weekendLogbookEntries.briefingId,
          eventDate: weekendLogbookEntries.eventDate,
          eventTime: weekendLogbookEntries.eventTime,
          lokasi: weekendLogbookEntries.lokasi,
          kelasNama: weekendLogbookEntries.kelasNama,
          kategori: weekendLogbookEntries.kategori,
          deskripsi: weekendLogbookEntries.deskripsi,
          status: weekendLogbookEntries.status,
          followupResolvedAt: weekendLogbookEntries.followupResolvedAt,
          followupResolvedBy: weekendLogbookEntries.followupResolvedBy,
          followupResolutionNote: weekendLogbookEntries.followupResolutionNote,
          attachmentUrl: weekendLogbookEntries.attachmentUrl,
          attachmentName: weekendLogbookEntries.attachmentName,
          createdBy: weekendLogbookEntries.createdBy,
          createdByName: users.namaLengkap,
          createdAt: weekendLogbookEntries.createdAt,
        })
        .from(weekendLogbookEntries)
        .leftJoin(users, eq(weekendLogbookEntries.createdBy, users.id))
        .where(eq(weekendLogbookEntries.briefingId, briefingRow.id))
        .orderBy(
          desc(weekendLogbookEntries.eventDate),
          desc(weekendLogbookEntries.eventTime),
          desc(weekendLogbookEntries.createdAt),
        ),

      db
        .select({
          id: auditLog.id,
          aksi: auditLog.aksi,
          detail: auditLog.detail,
          userName: users.namaLengkap,
          createdAt: auditLog.createdAt,
        })
        .from(auditLog)
        .leftJoin(users, eq(auditLog.userId, users.id))
        .where(
          and(
            eq(auditLog.entitasType, "weekend_briefing"),
            eq(auditLog.entitasId, briefingRow.id),
          ),
        )
        .orderBy(desc(auditLog.createdAt))
        .limit(50),
    ]);

    const userNameMap = new Map(staffRows.map((u) => [u.id, u.namaLengkap ?? "User"]));

    comments = commentRows.map((c) => ({
      ...c,
      authorName: c.authorName ?? "User",
    }));

    acks = ackRows.map((a) => ({
      ...a,
      userName: a.userName ?? "User",
    }));

    logbookEntries = logRows.map((l) => ({
      id: l.id,
      briefingId: l.briefingId,
      eventDate: l.eventDate,
      eventTime: l.eventTime,
      lokasi: l.lokasi,
      kelasNama: l.kelasNama,
      kategori: (l.kategori as LogbookKategori) ?? "lancar",
      deskripsi: l.deskripsi,
      status: (l.status as LogbookStatus) ?? "selesai",
      followupResolvedAt: l.followupResolvedAt,
      followupResolvedByName: l.followupResolvedBy
        ? (userNameMap.get(l.followupResolvedBy) ?? "User")
        : null,
      followupResolutionNote: l.followupResolutionNote,
      attachmentUrl: l.attachmentUrl,
      attachmentName: l.attachmentName,
      createdBy: l.createdBy,
      createdByName: l.createdByName ?? "User",
      createdAt: l.createdAt,
    }));

    activityLogs = auditRows.map((a) => {
      let detailText: string | null = null;
      if (typeof a.detail === "string") {
        try {
          const parsed = JSON.parse(a.detail) as { message?: string };
          detailText = typeof parsed?.message === "string" ? parsed.message : a.detail;
        } catch {
          detailText = a.detail;
        }
      } else if (a.detail && typeof a.detail === "object") {
        const msg = (a.detail as { message?: unknown }).message;
        detailText = typeof msg === "string" ? msg : JSON.stringify(a.detail);
      }
      return {
        id: String(a.id),
        aksi: a.aksi ?? "",
        detail: detailText,
        userName: a.userName ?? "User",
        createdAt: a.createdAt ?? new Date(),
      };
    });
  }

  const autoSessions: WeekendAutoSession[] = [
    ...trainingSessions.map((s) => ({
      id: `pelatihan-${s.id}`,
      source: "pelatihan" as const,
      tanggal: s.tanggal,
      jamMulai: s.jamMulai,
      jamSelesai: s.jamSelesai,
      namaKelas: s.namaKelas,
      program: s.programNama ?? "Pelatihan",
      mode: s.mode,
      lokasi: s.lokasi,
      materi: s.materi,
      isExamDay: s.isExamDay,
    })),
    ...examSessions.map((e) => ({
      id: `ujian-${e.id}`,
      source: "ujian" as const,
      tanggal: e.tanggal,
      jamMulai: e.jamMulai,
      jamSelesai: e.jamSelesai,
      namaKelas: e.namaKelas,
      program: e.program,
      mode: e.mode,
      lokasi: e.lokasi,
      materi: Array.isArray(e.mataPelajaran) ? e.mataPelajaran.join(", ") : null,
      isExamDay: true,
    })),
  ];

  // Aggregate unique classes per location/branch
  const locMap = new Map<
    string,
    { kelasSet: Set<string>; onlineSet: Set<string>; offlineSet: Set<string> }
  >();
  for (const s of autoSessions) {
    const locKey = s.lokasi?.trim() || (s.mode === "online" ? "Online" : "Lokasi belum diisi");
    if (!locMap.has(locKey)) {
      locMap.set(locKey, {
        kelasSet: new Set(),
        onlineSet: new Set(),
        offlineSet: new Set(),
      });
    }
    const entry = locMap.get(locKey)!;
    entry.kelasSet.add(s.namaKelas);
    if (s.mode.toLowerCase().includes("online")) {
      entry.onlineSet.add(s.namaKelas);
    } else {
      entry.offlineSet.add(s.namaKelas);
    }
  }

  const locationSummary = Array.from(locMap.entries()).map(([lokasi, v]) => ({
    lokasi,
    totalKelas: v.kelasSet.size,
    onlineCount: v.onlineSet.size,
    offlineCount: v.offlineSet.size,
  }));

  const effectivePicUserId =
    briefingRow?.picUserId ?? latestPicRow[0]?.picUserId ?? null;
  const picStaffMatch = effectivePicUserId
    ? staffRows.find((u) => u.id === effectivePicUserId)
    : null;

  return {
    weekendStartDate: saturday,
    weekendEndDate: sunday,
    briefing: briefingRow
      ? {
          id: briefingRow.id,
          title: briefingRow.title,
          summaryNote: briefingRow.summaryNote,
          picUserId: briefingRow.picUserId,
          createdByName: briefingRow.createdByName ?? "Admin",
          updatedAt: briefingRow.updatedAt,
        }
      : null,
    picUser: picStaffMatch
      ? { id: picStaffMatch.id, namaLengkap: picStaffMatch.namaLengkap ?? "Staf" }
      : null,
    defaultTitle,
    autoSessions,
    locationSummary,
    comments,
    acks,
    logbookEntries,
    activityLogs,
    recentWeekends: recentBriefingsRaw,
    staffOptions: staffRows
      .filter((u) => Boolean(u.namaLengkap))
      .map((u) => ({
        id: u.id,
        namaLengkap: u.namaLengkap!,
        avatarUrl: u.avatarUrl,
      })),
    currentUserId: session.user.id,
    canManage,
  };
}

// ─── MUTATIONS ───────────────────────────────────────────────────────────────

const summarySchema = z.object({
  weekendStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(1).max(200).optional(),
  summaryNote: z.string().max(10000).optional().nullable(),
});

export async function saveWeekendBriefingSummary(input: z.infer<typeof summarySchema>) {
  try {
    const parsed = summarySchema.parse(input);
    const session = await requirePermission("jadwalUjian", "view");
    const { saturday, sunday } = normalizeToWeekendPair(parsed.weekendStartDate);
    const briefing = await ensureBriefingExists(saturday, sunday, session.user.id, parsed.title);

    const sanitizedNote = parsed.summaryNote
      ? sanitizeAnnouncementHtml(parsed.summaryNote)
      : null;

    const summaryUpdatedAt = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(weekendBriefings)
        .set({
          title: parsed.title?.trim() || briefing.title,
          summaryNote:
            sanitizedNote && announcementHtmlToText(sanitizedNote) ? sanitizedNote : null,
          updatedBy: session.user.id,
          updatedAt: summaryUpdatedAt,
        })
        .where(eq(weekendBriefings.id, briefing.id));

      const auditId = await writeAuditLogReturningId(
        {
          userId: session.user.id,
          aksi: "WEEKEND_BRIEFING_UPDATED",
          entitasType: "weekend_briefing",
          entitasId: briefing.id,
          detail: { message: "Memperbarui catatan utama briefing weekend." },
        },
        tx,
      );

      if (briefing.picUserId && briefing.picUserId !== session.user.id) {
        await emitNotification(
          {
            userId: briefing.picUserId,
            type: "mention",
            title: `Update ${briefing.title}`,
            message:
              "Catatan utama briefing weekend telah diperbarui. Mohon dicek & konfirmasi siap bertugas.",
            entitasType: "weekend_briefing",
            entitasId: saturday,
            eventKey: buildNotificationEventKey(
              "weekend-briefing-summary",
              briefing.id,
              String(auditId),
            ),
            legacyAlwaysInApp: true,
          },
          tx,
        );
      }
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    revalidateNotificationPaths();
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menyimpan ringkasan briefing.",
    };
  }
}

const setPicSchema = z.object({
  weekendStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  picUserId: z.string().nullable(),
});

export async function setWeekendBriefingPic(input: z.infer<typeof setPicSchema>) {
  try {
    const parsed = setPicSchema.parse(input);
    const session = await requirePermission("jadwalUjian", "view");
    const { saturday, sunday } = normalizeToWeekendPair(parsed.weekendStartDate);
    const briefing = await ensureBriefingExists(saturday, sunday, session.user.id);

    const picUpdatedAt = new Date();
    const nextPicUserId = parsed.picUserId || null;
    await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ picUserId: weekendBriefings.picUserId, title: weekendBriefings.title })
        .from(weekendBriefings)
        .where(eq(weekendBriefings.id, briefing.id))
        .for("update");

      const previousPicUserId = locked?.picUserId ?? null;

      await tx
        .update(weekendBriefings)
        .set({
          picUserId: nextPicUserId,
          updatedBy: session.user.id,
          updatedAt: picUpdatedAt,
        })
        .where(eq(weekendBriefings.id, briefing.id));

      let picName = "Belum ditentukan";
      if (nextPicUserId) {
        const [picRow] = await tx
          .select({ namaLengkap: users.namaLengkap })
          .from(users)
          .where(eq(users.id, nextPicUserId))
          .limit(1);
        picName = picRow?.namaLengkap ?? "Staf";
      }

      const auditId = await writeAuditLogReturningId(
        {
          userId: session.user.id,
          aksi: "WEEKEND_BRIEFING_PIC_UPDATED",
          entitasType: "weekend_briefing",
          entitasId: briefing.id,
          detail: { message: `PIC Staf Admin Weekend diubah ke ${picName}.` },
        },
        tx,
      );

      if (
        nextPicUserId &&
        nextPicUserId !== previousPicUserId &&
        nextPicUserId !== session.user.id
      ) {
        const briefingTitle = locked?.title ?? briefing.title;
        await emitNotification(
          {
            userId: nextPicUserId,
            type: "mention",
            title: `PIC ${briefingTitle}`,
            message: `Anda ditunjuk sebagai PIC Staf Admin Weekend untuk ${briefingTitle}.`,
            entitasType: "weekend_briefing",
            entitasId: saturday,
            eventKey: buildNotificationEventKey(
              "weekend-briefing-pic",
              briefing.id,
              String(auditId),
            ),
            legacyAlwaysInApp: true,
          },
          tx,
        );
      }
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    revalidateNotificationPaths();
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal mengatur PIC Staf Admin Weekend.",
    };
  }
}

const uploadAttachmentSchema = z.object({
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(120),
  dataUrl: z.string().min(10),
});

export async function uploadWeekendAttachment(input: z.infer<typeof uploadAttachmentSchema>) {
  try {
    const parsed = uploadAttachmentSchema.parse(input);
    const session = await requirePermission("jadwalUjian", "view");
    enforceUploadRateLimit(session.user.id);

    const payload = parseDataUrl(parsed.dataUrl);
    const maxBytes = Math.max(1, env.STORAGE_MAX_FILE_MB || 20) * 1024 * 1024;
    if (payload.body.byteLength > maxBytes) {
      return {
        ok: false as const,
        error: `Ukuran file melebihi batas ${env.STORAGE_MAX_FILE_MB || 20} MB.`,
      };
    }

    const storage = getStorageProvider();
    const res = await storage.upload({
      body: payload.body,
      fileName: sanitizeFileName(parsed.fileName),
      contentType: parsed.contentType,
      folder: "weekend-briefings",
    });

    return {
      ok: true as const,
      data: {
        url: res.url,
        fileName: res.fileName || sanitizeFileName(parsed.fileName),
      },
    };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal mengunggah lampiran.",
    };
  }
}

const createCommentSchema = z.object({
  weekendStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  content: z.string().trim().min(1, "Isi catatan tidak boleh kosong.").max(20000),
  parentId: z.string().optional().nullable(),
  attachmentUrl: z.string().optional().nullable(),
  attachmentName: z.string().max(255).optional().nullable(),
});

export async function createWeekendComment(input: z.infer<typeof createCommentSchema>) {
  try {
    const parsed = createCommentSchema.parse(input);
    const sanitizedContent = sanitizeAnnouncementHtml(parsed.content);
    const plainText = announcementHtmlToText(sanitizedContent);
    if (!plainText) {
      return { ok: false as const, error: "Isi catatan tidak boleh kosong." };
    }

    const session = await requirePermission("jadwalUjian", "view");
    const { saturday, sunday } = normalizeToWeekendPair(parsed.weekendStartDate);
    const briefing = await ensureBriefingExists(saturday, sunday, session.user.id);

    const inserted = await db.transaction(async (tx) => {
      const [commentRow] = await tx
        .insert(weekendBriefingComments)
        .values({
          briefingId: briefing.id,
          parentId: parsed.parentId ?? null,
          authorId: session.user.id,
          content: sanitizedContent,
          attachmentUrl: parsed.attachmentUrl ?? null,
          attachmentName: parsed.attachmentName ?? null,
        })
        .returning();

      const mentionParts = splitMentions(plainText).filter((p) => p.mention);
      if (mentionParts.length > 0 && commentRow) {
        const activeUsers = await tx
          .select({ id: users.id, namaLengkap: users.namaLengkap })
          .from(users)
          .where(eq(users.isActive, true));

        const notified = new Set<string>();
        const actorName =
          (session.user as { namaLengkap?: string; name?: string }).namaLengkap ??
          session.user.name ??
          "Staf";

        const mentionTargets: string[] = [];
        for (const part of mentionParts) {
          const mentionQuery = part.text.replace(/^@/, "").trim().toLowerCase();
          if (!mentionQuery) continue;
          const matched = activeUsers.find(
            (u) =>
              u.id !== session.user.id &&
              u.namaLengkap &&
              u.namaLengkap.toLowerCase().startsWith(mentionQuery),
          );
          if (matched && !notified.has(matched.id)) {
            notified.add(matched.id);
            mentionTargets.push(matched.id);
          }
        }

        if (mentionTargets.length > 0) {
          const mentionEventKey = buildNotificationEventKey(
            "weekend-briefing-mention",
            commentRow.id,
          );
          await emitNotificationBulk(
            mentionTargets.map((targetUserId) => ({
              userId: targetUserId,
              type: "mention" as const,
              title: `Mention di ${briefing.title}`,
              message: `${actorName} menyebut Anda: "${plainText.slice(0, 120)}"`,
              entitasType: "weekend_briefing",
              entitasId: saturday,
              eventKey: mentionEventKey,
              legacyAlwaysInApp: true,
            })),
            tx,
          );
        }
      }

      await writeAuditLog(
        {
          userId: session.user.id,
          aksi: parsed.parentId ? "WEEKEND_COMMENT_REPLY" : "WEEKEND_COMMENT_CREATED",
          entitasType: "weekend_briefing",
          entitasId: briefing.id,
          detail: { message: plainText.slice(0, 140) },
        },
        tx,
      );

      return commentRow;
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    revalidateNotificationPaths();
    return { ok: true as const, data: inserted };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menambahkan catatan.",
    };
  }
}

export async function deleteWeekendComment(commentId: string) {
  try {
    const session = await requirePermission("jadwalUjian", "view");
    const [existing] = await db
      .select()
      .from(weekendBriefingComments)
      .where(eq(weekendBriefingComments.id, commentId))
      .limit(1);

    if (!existing) return { ok: false as const, error: "Catatan tidak ditemukan." };
    const access = await getCurrentUserAccess();
    const canDeleteAny = Boolean(
      access?.isSuperAdmin ||
        access?.capabilities.includes("jadwal_ujian:manage"),
    );
    if (existing.authorId !== session.user.id && !canDeleteAny) {
      return { ok: false as const, error: "Anda tidak memiliki izin menghapus catatan ini." };
    }

    await db
      .delete(weekendBriefingComments)
      .where(eq(weekendBriefingComments.id, commentId));

    await writeAuditLog({
      userId: session.user.id,
      aksi: "WEEKEND_COMMENT_DELETED",
      entitasType: "weekend_briefing",
      entitasId: existing.briefingId,
      detail: { message: `Menghapus catatan: "${existing.content.slice(0, 80)}"` },
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menghapus catatan.",
    };
  }
}

const ackSchema = z.object({
  weekendStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(255).optional().nullable(),
});

export async function acknowledgeWeekendBriefing(input: z.infer<typeof ackSchema>) {
  try {
    const parsed = ackSchema.parse(input);
    const session = await requirePermission("jadwalUjian", "view");
    const { saturday, sunday } = normalizeToWeekendPair(parsed.weekendStartDate);
    const briefing = await ensureBriefingExists(saturday, sunday, session.user.id);

    if (!briefing.picUserId) {
      return {
        ok: false as const,
        error: "PIC Staf Admin Weekend belum ditentukan.",
      };
    }
    if (briefing.picUserId !== session.user.id) {
      return {
        ok: false as const,
        error: "Hanya PIC Staf Admin Weekend yang ditunjuk yang dapat mengonfirmasi siap bertugas.",
      };
    }

    await db
      .insert(weekendBriefingAcks)
      .values({
        briefingId: briefing.id,
        userId: session.user.id,
        note: parsed.note?.trim() || null,
        acknowledgedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [weekendBriefingAcks.briefingId, weekendBriefingAcks.userId],
        set: {
          note: parsed.note?.trim() || null,
          acknowledgedAt: new Date(),
        },
      });

    await writeAuditLog({
      userId: session.user.id,
      aksi: "WEEKEND_BRIEFING_ACKNOWLEDGED",
      entitasType: "weekend_briefing",
      entitasId: briefing.id,
      detail: {
        message: parsed.note?.trim()
          ? `Konfirmasi siap bertugas: "${parsed.note.trim()}"`
          : "Konfirmasi telah membaca briefing & siap bertugas.",
      },
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menyimpan konfirmasi.",
    };
  }
}

const logbookCreateSchema = z.object({
  weekendStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  eventTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional()
    .nullable(),
  lokasi: z.string().trim().max(120).optional().nullable(),
  kelasNama: z.string().trim().max(200).optional().nullable(),
  kategori: z.enum(["lancar", "teknis", "pengajar", "peserta", "fasilitas", "kelas_pengganti", "lainnya"]),
  deskripsi: z.string().trim().min(1, "Deskripsi logbook wajib diisi.").max(20000),
  status: z.enum(["selesai", "perlu_followup"]),
  attachmentUrl: z.string().optional().nullable(),
  attachmentName: z.string().max(255).optional().nullable(),
});

export async function createWeekendLogbookEntry(input: z.infer<typeof logbookCreateSchema>) {
  try {
    const parsed = logbookCreateSchema.parse(input);
    const sanitizedDesc = sanitizeAnnouncementHtml(parsed.deskripsi);
    const plainDesc = announcementHtmlToText(sanitizedDesc);
    if (!plainDesc) {
      return { ok: false as const, error: "Deskripsi logbook wajib diisi." };
    }

    const session = await requirePermission("jadwalUjian", "view");
    const { saturday, sunday } = normalizeToWeekendPair(parsed.weekendStartDate);
    const briefing = await ensureBriefingExists(saturday, sunday, session.user.id);

    const [inserted] = await db
      .insert(weekendLogbookEntries)
      .values({
        briefingId: briefing.id,
        eventDate: parsed.eventDate,
        eventTime: parsed.eventTime || null,
        lokasi: parsed.lokasi || null,
        kelasNama: parsed.kelasNama || null,
        kategori: parsed.kategori,
        deskripsi: sanitizedDesc,
        status: parsed.status,
        attachmentUrl: parsed.attachmentUrl ?? null,
        attachmentName: parsed.attachmentName ?? null,
        createdBy: session.user.id,
      })
      .returning();

    await writeAuditLog({
      userId: session.user.id,
      aksi: "WEEKEND_LOGBOOK_CREATED",
      entitasType: "weekend_briefing",
      entitasId: briefing.id,
      detail: {
        message: `[${parsed.kategori.toUpperCase()}] ${parsed.kelasNama ? `${parsed.kelasNama} — ` : ""}${plainDesc.slice(0, 120)}`,
      },
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    return { ok: true as const, data: inserted };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal mencatat entri logbook.",
    };
  }
}

const resolveFollowupSchema = z.object({
  entryId: z.string().min(1),
  resolutionNote: z.string().trim().max(1000).optional().nullable(),
});

export async function resolveWeekendLogbookFollowup(
  input: z.infer<typeof resolveFollowupSchema>,
) {
  try {
    const parsed = resolveFollowupSchema.parse(input);
    const session = await requirePermission("jadwalUjian", "view");

    const [existing] = await db
      .select()
      .from(weekendLogbookEntries)
      .where(eq(weekendLogbookEntries.id, parsed.entryId))
      .limit(1);

    if (!existing) return { ok: false as const, error: "Entri logbook tidak ditemukan." };

    await db
      .update(weekendLogbookEntries)
      .set({
        status: "selesai",
        followupResolvedAt: new Date(),
        followupResolvedBy: session.user.id,
        followupResolutionNote: parsed.resolutionNote?.trim() || "Ditindaklanjuti",
        updatedAt: new Date(),
      })
      .where(eq(weekendLogbookEntries.id, existing.id));

    await writeAuditLog({
      userId: session.user.id,
      aksi: "WEEKEND_LOGBOOK_RESOLVED",
      entitasType: "weekend_briefing",
      entitasId: existing.briefingId,
      detail: {
        message: `Menyelesaikan follow-up: ${parsed.resolutionNote?.trim() || existing.deskripsi.slice(0, 100)}`,
      },
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menyelesaikan follow-up.",
    };
  }
}

export async function deleteWeekendLogbookEntry(entryId: string) {
  try {
    const session = await requirePermission("jadwalUjian", "view");
    const [existing] = await db
      .select()
      .from(weekendLogbookEntries)
      .where(eq(weekendLogbookEntries.id, entryId))
      .limit(1);

    if (!existing) return { ok: false as const, error: "Entri logbook tidak ditemukan." };
    const access = await getCurrentUserAccess();
    const canDeleteAny = Boolean(
      access?.isSuperAdmin ||
        access?.capabilities.includes("jadwal_ujian:manage"),
    );
    if (existing.createdBy !== session.user.id && !canDeleteAny) {
      return { ok: false as const, error: "Anda tidak memiliki izin menghapus entri ini." };
    }

    await db
      .delete(weekendLogbookEntries)
      .where(eq(weekendLogbookEntries.id, existing.id));

    await writeAuditLog({
      userId: session.user.id,
      aksi: "WEEKEND_LOGBOOK_DELETED",
      entitasType: "weekend_briefing",
      entitasId: existing.briefingId,
      detail: { message: `Menghapus entri logbook: "${existing.deskripsi.slice(0, 80)}"` },
    });

    revalidatePath("/jadwal-ujian/catatan-weekend");
    return { ok: true as const };
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Gagal menghapus entri logbook.",
    };
  }
}
