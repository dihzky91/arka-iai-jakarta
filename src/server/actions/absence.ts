"use server";

import { and, desc, eq, gte, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { employeeExists } from "@/server/lib/employee-identity";
import { db } from "@/server/db";
import { absenceReports, absensiKaryawan, attendanceCorrectionEffective, pengajuanCuti, users } from "@/server/db/schema";
import { requireSession } from "@/server/actions/auth";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";
import { getEffectiveLeaveWorkDates, getReturnScheduleDates } from "@/server/lib/leave-workdates";
import { enumerateDates, isValidIsoDate } from "@/lib/cuti-utils";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import { isAbsenceReportDateAllowed, isSickEvidenceRequired, sickEvidenceDeadline, getSickEvidenceState } from "@/lib/absence-policy";
import { lockAttendanceUserRows, lockAttendanceDayPairs } from "@/server/lib/attendance-lock";
import { writeAuditLog } from "@/server/lib/audit";
import { getStorageProvider } from "@/lib/storage";
import { HybridStorageProvider } from "@/lib/storage/providers/hybrid";
import { CUTI_ATTACHMENT_MAX_BYTES, CUTI_ATTACHMENT_MIME_TYPES, cutiAttachmentFolder } from "@/server/lib/cuti-access";
import { validateMagicBytes } from "@/lib/storage/utils";
import { enforceUploadRateLimit } from "@/lib/rate-limit/upload-guard";

const date = z.string().refine(isValidIsoDate, "Tanggal tidak valid.");
const reportSchema = z.object({
  kind: z.enum(["sakit", "izin"]),
  startDate: date,
  endDate: date,
  reason: z.string().trim().min(3).max(1000),
}).refine(v => v.endDate >= v.startDate, "Tanggal selesai sebelum tanggal mulai.");

async function activeUser() {
  const session = await requireSession();
  const [row] = await db.select({ active: users.isActive }).from(users).where(eq(users.id, session.user.id)).limit(1);
  if (!row?.active) throw new Error("Akun tidak aktif.");
  return session.user.id;
}
function refresh() {
  revalidatePath("/absensi");
  revalidatePath("/absensi/ketidakhadiran");
  revalidatePath("/absensi/laporan");
}
export async function listAbsenceReports(scope?: "mine" | "review") {
  const userId = await activeUser();
  const canReview = await userHasExplicitCapability(userId, "absensi:absence_review");
  const rows = await db.select({ report: absenceReports, name: users.namaLengkap })
    .from(absenceReports).innerJoin(users, eq(absenceReports.userId, users.id))
    .where(canReview && scope === "review" ? ne(absenceReports.userId, userId) : canReview && scope === undefined ? undefined : eq(absenceReports.userId, userId))
    .orderBy(desc(absenceReports.createdAt)).limit(100);
  const today = getTodayIsoInJakarta(new Date());
  return { userId, canReview, today, rows: rows.map(({report, name}) => ({
    ...report, name,
    evidenceState: getSickEvidenceState({ required: report.evidenceRequired,
      hasEvidence: !!report.evidenceUrl, dueDate: report.evidenceDueDate, today }),
  })) };
}
export async function createAbsenceReport(input: unknown) {
  const userId = await activeUser();
  const data = reportSchema.parse(input);
  const today = getTodayIsoInJakarta(new Date());
  if (!isAbsenceReportDateAllowed(data.startDate, today)) throw new Error("Laporan dapat diajukan hari ini atau maksimal 30 hari sebelumnya.");
  if (data.endDate > addDaysToIsoDate(today, 30)) throw new Error("Tanggal akhir maksimal 30 hari ke depan.");
  const id = crypto.randomUUID();
  await db.transaction(async tx => {
    await lockAttendanceUserRows(tx,[userId]);
    if (!await employeeExists(userId, true, tx)) throw new Error("Hanya pegawai aktif dapat membuat laporan.");
    await lockAttendanceDayPairs(tx,enumerateDates(data.startDate,data.endDate).map(workDate=>({userId,workDate})));
    const [overlap] = await tx.select({ id: absenceReports.id }).from(absenceReports).where(and(
      eq(absenceReports.userId, userId), ne(absenceReports.status, "rejected"),
      lte(absenceReports.startDate, data.endDate), gte(absenceReports.endDate, data.startDate),
    )).limit(1);
    const [cuti] = await tx.select({ id: pengajuanCuti.id }).from(pengajuanCuti).where(and(
      eq(pengajuanCuti.userId, userId), inArray(pengajuanCuti.status, ["diajukan", "disetujui"]),
      lte(pengajuanCuti.tanggalMulai, data.endDate), gte(pengajuanCuti.tanggalSelesai, data.startDate),
    )).limit(1);
    if (overlap || cuti) throw new Error("Periode bertumpang tindih dengan laporan atau cuti aktif.");
    const workDates = await getEffectiveLeaveWorkDates(userId, data.startDate, data.endDate, tx);
    if (!workDates.length) throw new Error("Tidak ada hari kerja efektif dalam periode tersebut.");
    const adjacentSick = data.kind==="sakit" ? await tx.select({id:absenceReports.id}).from(absenceReports).where(and(
      eq(absenceReports.userId,userId),eq(absenceReports.kind,"sakit"),ne(absenceReports.status,"rejected"),
      or(eq(absenceReports.endDate,addDaysToIsoDate(data.startDate,-1)),eq(absenceReports.startDate,addDaysToIsoDate(data.endDate,1))),
    )).limit(1) : [];
    await tx.insert(absenceReports).values({ ...data, id, userId, workDates,
      evidenceRequired: data.kind === "sakit" && (isSickEvidenceRequired(data.startDate, data.endDate)||adjacentSick.length>0) });
    await writeAuditLog({ userId, aksi: "ABSENCE_REPORTED", entitasType: "absence_report", entitasId: id,
      detail: { kind: data.kind, workDates } }, tx);
  });
  refresh();
}
export async function reviewAbsenceReport(id: string, action: "approved" | "rejected", note: string) {
  const userId = await activeUser();
  const parsed = z.object({id:z.string().uuid(), action:z.enum(["approved","rejected"]), note:z.string().trim().max(500)}).parse({id,action,note});
  if (parsed.action === "rejected" && parsed.note.length < 3) throw new Error("Alasan penolakan wajib diisi.");
  if (!await userHasExplicitCapability(userId, "absensi:absence_review")) throw new Error("Forbidden");
  await db.transaction(async tx => {
    const [initial] = await tx.select({ owner: absenceReports.userId }).from(absenceReports).where(eq(absenceReports.id,id));
    if (!initial || initial.owner === userId) throw new Error("Tidak dapat memverifikasi laporan sendiri.");
    await lockAttendanceUserRows(tx,[initial.owner]);
    const [report] = await tx.select().from(absenceReports).where(eq(absenceReports.id,id)).for("update");
    if (!report || report.status !== "pending") throw new Error("Laporan sudah diproses.");
    if (!await userHasExplicitCapability(userId, "absensi:absence_review",tx)) throw new Error("Forbidden");
    if (action === "approved") {
      await lockAttendanceDayPairs(tx,report.workDates.map(workDate=>({userId:report.userId,workDate})));
      // Keep real attendance facts intact. Do not overwrite a local row or a correction.
      const existing = await tx.select({id:absensiKaryawan.id}).from(absensiKaryawan).where(and(
        eq(absensiKaryawan.userId,report.userId), inArray(absensiKaryawan.tanggal,report.workDates),
        inArray(absensiKaryawan.sumber,["arka","manual"]),
      )).limit(1);
      const corrections = await tx.select({id:attendanceCorrectionEffective.requestId}).from(attendanceCorrectionEffective).where(and(eq(attendanceCorrectionEffective.userId,report.userId),inArray(attendanceCorrectionEffective.workDate,report.workDates))).limit(1);
      if (existing.length || corrections.length) throw new Error("Terdapat catatan absensi pada periode ini. Selesaikan konflik melalui pengelola absensi.");
      await tx.insert(absensiKaryawan).values(report.workDates.map(tanggal=>({
        id:crypto.randomUUID(), userId:report.userId, tanggal, status:report.kind,
        sumber:"arka" as const, modeKerja:"wfo" as const, keterlambatanMenit:0,
        catatan:`Laporan ${report.kind} terverifikasi [absence:${id}]`,
      })));
    }
    await tx.update(absenceReports).set({status:action, reviewedBy:userId, reviewedAt:new Date(), reviewNote:parsed.note||null, updatedAt:new Date()}).where(eq(absenceReports.id,id));
    await writeAuditLog({userId,aksi:action==="approved"?"ABSENCE_APPROVED":"ABSENCE_REJECTED",entitasType:"absence_report",entitasId:id},tx);
  });
  refresh();
}
export async function recordAbsenceReturn(id: string, returnDate: string) {
  const userId = await activeUser();
  date.parse(returnDate);
  const today = getTodayIsoInJakarta(new Date());
  if (returnDate > today) throw new Error("Tanggal kembali belum terjadi.");
  await db.transaction(async tx=>{
    const [report] = await tx.select().from(absenceReports).where(and(eq(absenceReports.id,id),eq(absenceReports.userId,userId))).for("update");
    if (!report || report.kind !== "sakit" || report.status === "rejected" || report.actualReturnDate || returnDate <= report.endDate) throw new Error("Tanggal kembali tidak valid.");
    const dates = await getReturnScheduleDates(userId,returnDate,addDaysToIsoDate(returnDate,30),tx);
    if (!dates.includes(returnDate)) throw new Error("Tanggal kembali harus hari kerja efektif.");
    const deadline = sickEvidenceDeadline(returnDate,dates);
    if (!deadline) throw new Error("Jadwal belum cukup untuk menentukan tenggat.");
    await tx.update(absenceReports).set({actualReturnDate:returnDate,evidenceDueDate:deadline,updatedAt:new Date()}).where(eq(absenceReports.id,id));
    await writeAuditLog({userId,aksi:"ABSENCE_RETURN_RECORDED",entitasType:"absence_report",entitasId:id,detail:{returnDate,deadline}},tx);
  });
  refresh();
}
export async function uploadAbsenceEvidence(id: string, formData: FormData) {
  const userId = await activeUser();
  const [report] = await db.select().from(absenceReports).where(and(eq(absenceReports.id,id),eq(absenceReports.userId,userId))).limit(1);
  if (!report || report.kind !== "sakit" || report.status === "rejected" || report.evidenceUrl) throw new Error("Laporan tidak dapat diberi lampiran.");
  enforceUploadRateLimit(userId);
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size || file.size > CUTI_ATTACHMENT_MAX_BYTES) throw new Error("Lampiran maksimal 5 MB.");
  const mime = file.type.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!CUTI_ATTACHMENT_MIME_TYPES.has(mime) || !validateMagicBytes(buffer,mime)) throw new Error("Format lampiran tidak valid.");
  const storage = getStorageProvider();
  const folder = cutiAttachmentFolder(userId);
  if (storage.kind === "cloudinary" || (storage instanceof HybridStorageProvider && storage.resolveUploadTarget({folder}) === "cloudinary"))
    throw new Error("Penyimpanan privat lampiran belum dikonfigurasi.");
  const uploaded=await storage.upload({body:buffer,fileName:file.name,contentType:mime,folder});
  await db.transaction(async tx=>{
    const [updated] = await tx.update(absenceReports).set({evidenceUrl:`/api/files/${uploaded.key}`,evidenceName:file.name.slice(0,255),updatedAt:new Date()})
      .where(and(eq(absenceReports.id,id),eq(absenceReports.userId,userId),isNull(absenceReports.evidenceUrl),ne(absenceReports.status,"rejected"))).returning({id:absenceReports.id});
    if (!updated) throw new Error("Laporan berubah. Unggah ulang dari halaman laporan.");
    await writeAuditLog({userId,aksi:"ABSENCE_EVIDENCE_ADDED",entitasType:"absence_report",entitasId:id},tx);
  });
  refresh();
}
