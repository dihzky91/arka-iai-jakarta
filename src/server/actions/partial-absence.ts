"use server";
import {and,desc,eq,ne} from "drizzle-orm";
import {z} from "zod";
import {revalidatePath} from "next/cache";
import {employeeExists} from "@/server/lib/employee-identity";
import {db} from "@/server/db";
import {partialAbsenceReports,users} from "@/server/db/schema";
import {requireSession} from "@/server/actions/auth";
import {emitNotification} from "@/server/lib/notifications";
import {listActiveUsersWithExplicitCapability,userHasExplicitCapability} from "@/server/lib/user-capabilities";
import {resolveEffectiveAttendance} from "@/server/lib/attendance-effective";
import {lockAttendanceUserRows,lockAttendanceDayPairs} from "@/server/lib/attendance-lock";
import {writeAuditLog} from "@/server/lib/audit";
import {addDaysToIsoDate,getTodayIsoInJakarta,parseIsoDateTimeInJakarta} from "@/lib/utils";
import {validOperationalDate} from "@/lib/date-input-id";

async function activeUser(){const s=await requireSession();const [u]=await db.select({active:users.isActive}).from(users).where(eq(users.id,s.user.id));if(!u?.active)throw new Error("Akun tidak aktif.");return s.user.id;}
function refresh(){for(const path of ["/absensi","/absensi/ketidakhadiran/izin-jam-kerja","/absensi/laporan"])revalidatePath(path);}
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const input=z.object({kind:z.enum(["temporary","early_departure"]),workDate:z.string().refine(validOperationalDate),start:time.optional(),end:time.optional(),reason:z.string().trim().min(3).max(1000)});
export async function listPartialAbsenceReports(review=false){
 const userId=await activeUser();const canReview=await userHasExplicitCapability(userId,"absensi:absence_review");
 const rows=await db.select({report:partialAbsenceReports,name:users.namaLengkap}).from(partialAbsenceReports).innerJoin(users,eq(users.id,partialAbsenceReports.userId)).where(review&&canReview?ne(partialAbsenceReports.userId,userId):eq(partialAbsenceReports.userId,userId)).orderBy(desc(partialAbsenceReports.createdAt)).limit(100);
 return {rows,canReview,today:getTodayIsoInJakarta(new Date())};
}
export async function createPartialAbsence(raw:unknown){
 const userId=await activeUser(),v=input.parse(raw),now=new Date(),today=getTodayIsoInJakarta(now);
 if(v.workDate>today||v.workDate<addDaysToIsoDate(today,-30))throw new Error("Tanggal laporan maksimal 30 hari sebelumnya.");
 if((!v.start&&v.workDate!==today)||(v.end&&v.kind!=="temporary"))throw new Error("Jam laporan tidak valid.");
 await db.transaction(async tx=>{
  await lockAttendanceUserRows(tx,[userId]);if(!await employeeExists(userId,true,tx))throw new Error("Hanya pegawai aktif dapat membuat laporan.");await lockAttendanceDayPairs(tx,[{userId,workDate:v.workDate}]);
  const effective=await resolveEffectiveAttendance(userId,v.workDate,{executor:tx,now});
  if(!effective.checkIn.at||effective.conflictReason)throw new Error("Tidak ada absensi masuk yang valid.");
  const start=v.start?parseIsoDateTimeInJakarta(v.workDate,v.start):now;
  const end=v.end?parseIsoDateTimeInJakarta(v.workDate,v.end):null;
  if(start<effective.checkIn.at||start>now||end&&(end<=start||end>now)||effective.checkOut.at&&(start>effective.checkOut.at||end&&end>effective.checkOut.at))throw new Error("Jam izin harus berada dalam waktu kehadiran aktual.");
  if(v.kind==="temporary"&&!end&&(v.workDate!==today||effective.checkOut.at))throw new Error("Laporan susulan wajib mencatat jam kembali.");
  const previous=await tx.select().from(partialAbsenceReports).where(and(eq(partialAbsenceReports.userId,userId),eq(partialAbsenceReports.workDate,v.workDate),ne(partialAbsenceReports.status,"rejected")));
  if(previous.some(p=>start.getTime()<(p.returnedAt?.getTime()??Infinity)&&p.startedAt.getTime()<(end?.getTime()??Infinity)))throw new Error("Terdapat izin yang bertumpang tindih.");
  const id=crypto.randomUUID();await tx.insert(partialAbsenceReports).values({id,userId,workDate:v.workDate,kind:v.kind,startedAt:start,returnedAt:end,reason:v.reason});
  await writeAuditLog({userId,aksi:"PARTIAL_ABSENCE_REPORTED",entitasType:"partial_absence",entitasId:id,detail:{workDate:v.workDate,kind:v.kind}},tx);
  for(const reviewer of await listActiveUsersWithExplicitCapability("absensi:absence_review",tx)){
   if(reviewer.id!==userId)await emitNotification({userId:reviewer.id,type:"system",title:"Izin jam kerja baru",message:"Ada laporan izin saat jam kerja yang memerlukan verifikasi.",entitasType:"partial_absence_review",entitasId:id,eventKey:"partial-absence:"+id+":review:"+reviewer.id},tx);
  }
 });refresh();
}
export async function recordPartialReturn(id:string,returnTime?:string){
 const userId=await activeUser();z.string().uuid().parse(id);if(returnTime!==undefined)time.parse(returnTime);
 await db.transaction(async tx=>{
  await lockAttendanceUserRows(tx,[userId]);
  const [p]=await tx.select().from(partialAbsenceReports).where(and(eq(partialAbsenceReports.id,id),eq(partialAbsenceReports.userId,userId))).for("update");
  if(!p||p.kind!=="temporary"||p.returnedAt||p.status!=="pending")throw new Error("Izin tidak dapat diperbarui.");
  await lockAttendanceDayPairs(tx,[{userId,workDate:p.workDate}]);
  const now=new Date(),today=getTodayIsoInJakarta(now),at=returnTime?parseIsoDateTimeInJakarta(p.workDate,returnTime):now;
  const e=await resolveEffectiveAttendance(userId,p.workDate,{executor:tx,now});
  if((!returnTime&&today!==p.workDate)||at<=p.startedAt||at>now||e.checkOut.at&&at>e.checkOut.at)throw new Error("Jam kembali tidak valid. Gunakan jam aktual untuk laporan susulan.");
  await tx.update(partialAbsenceReports).set({returnedAt:at,updatedAt:now}).where(eq(partialAbsenceReports.id,id));
  await writeAuditLog({userId,aksi:"PARTIAL_ABSENCE_RETURNED",entitasType:"partial_absence",entitasId:id},tx);
 });refresh();
}
export async function reviewPartialAbsence(id:string,status:"approved"|"rejected",note:string){
 const userId=await activeUser();const v=z.object({id:z.string().uuid(),status:z.enum(["approved","rejected"]),note:z.string().trim().max(500)}).parse({id,status,note});
 if(v.status==="rejected"&&v.note.length<3)throw new Error("Alasan penolakan wajib.");
 if(!await userHasExplicitCapability(userId,"absensi:absence_review"))throw new Error("Tidak memiliki akses verifikasi.");
 await db.transaction(async tx=>{
  const [initial]=await tx.select({owner:partialAbsenceReports.userId}).from(partialAbsenceReports).where(eq(partialAbsenceReports.id,id));
  if(!initial||initial.owner===userId)throw new Error("Tidak boleh memverifikasi sendiri.");
  await lockAttendanceUserRows(tx,[initial.owner]);const [p]=await tx.select().from(partialAbsenceReports).where(eq(partialAbsenceReports.id,id)).for("update");
  if(!p||p.status!=="pending"||!await userHasExplicitCapability(userId,"absensi:absence_review",tx))throw new Error("Laporan tidak dapat diproses.");
  await lockAttendanceDayPairs(tx,[{userId:p.userId,workDate:p.workDate}]);
  if(v.status==="approved"){
   const e=await resolveEffectiveAttendance(p.userId,p.workDate,{executor:tx});
   if(!e.checkIn.at||e.conflictReason||p.startedAt<e.checkIn.at)throw new Error("Periksa fakta kehadiran.");
   if(p.kind==="temporary"&&(!p.returnedAt||e.checkOut.at&&p.returnedAt>e.checkOut.at))throw new Error("Jam kembali aktual diperlukan.");
   if(p.kind==="early_departure"&&(!e.checkOut.at||e.checkOut.at<p.startedAt))throw new Error("Clock Out aktual diperlukan.");
  }
  await tx.update(partialAbsenceReports).set({status:v.status,reviewedBy:userId,reviewedAt:new Date(),reviewNote:v.note||null,updatedAt:new Date()}).where(eq(partialAbsenceReports.id,id));
  await writeAuditLog({userId,aksi:v.status==="approved"?"PARTIAL_ABSENCE_APPROVED":"PARTIAL_ABSENCE_REJECTED",entitasType:"partial_absence",entitasId:id},tx);
  await emitNotification({userId:p.userId,type:"system",title:"Status izin jam kerja",message:v.status==="approved"?"Laporan izin jam kerja disetujui.":"Laporan izin jam kerja ditolak. Lihat detail di ARKA.",entitasType:"partial_absence",entitasId:id,eventKey:"partial-absence:"+id+":"+v.status},tx);
 });refresh();
}
