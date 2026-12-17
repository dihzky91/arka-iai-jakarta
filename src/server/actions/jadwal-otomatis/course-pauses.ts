"use server";
import { and, asc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { classSessions, makeupSessions, coursePauses, kelasPelatihan, programs } from "@/server/db/schema";
import { requirePermission } from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { validOperationalDate } from "@/lib/date-input-id";

const date = z.string().refine(validOperationalDate);
const inputSchema = z.object({kelasIds:z.array(z.string().min(1)).min(1).max(100),
 startDate:date,endDate:date,reason:z.string().trim().min(3).max(300),acknowledge:z.boolean()})
 .refine(v=>v.endDate>=v.startDate,"Tanggal akhir sebelum tanggal awal.");

export async function listCoursePauses() {
 await requirePermission("jadwalPelatihan","view");
 return db.select({id:coursePauses.id,kelasId:coursePauses.kelasId,namaKelas:kelasPelatihan.namaKelas,
  startDate:coursePauses.startDate,endDate:coursePauses.endDate,reason:coursePauses.reason})
 .from(coursePauses).innerJoin(kelasPelatihan,eq(kelasPelatihan.id,coursePauses.kelasId))
 .where(isNull(coursePauses.cancelledAt)).orderBy(asc(coursePauses.startDate));
}
function refresh(){for(const path of ["/jadwal-otomatis","/kalender","/dashboard","/jadwal-ujian/catatan-weekend"]) revalidatePath(path);}
export async function createCoursePause(input:unknown) {
 const session=await requirePermission("jadwalPelatihan","manage");
 const v=inputSchema.parse(input); const ids=[...new Set(v.kelasIds)].sort();
 const result=await db.transaction(async tx=>{
  const classes=await tx.select({id:kelasPelatihan.id,status:kelasPelatihan.status,start:kelasPelatihan.startDate,end:kelasPelatihan.endDate})
   .from(kelasPelatihan).where(inArray(kelasPelatihan.id,ids)).orderBy(asc(kelasPelatihan.id)).for("update");
  if(classes.length!==ids.length||classes.some(c=>c.status!=="active"||v.startDate<c.start||(c.end&&v.endDate>=c.end))) throw new Error("Pilih kelas aktif dan periode sebelum akhir kelas.");
  const allowed=await tx.select({id:kelasPelatihan.id,program:programs.name,code:programs.code}).from(kelasPelatihan)
   .innerJoin(programs,eq(programs.id,kelasPelatihan.programId)).where(inArray(kelasPelatihan.id,ids));
  if(allowed.some(c=>!/(brevet\s*(ab|c)\b|\bbfa\b|^ab$|^c$)/i.test(c.program+" "+c.code)&&!/^(AB|C|BFA)$/i.test(c.code))) throw new Error("Hanya program Brevet AB, C, atau BFA.");
  const overlap=await tx.select({id:coursePauses.id}).from(coursePauses).where(and(inArray(coursePauses.kelasId,ids),isNull(coursePauses.cancelledAt),lte(coursePauses.startDate,v.endDate),gte(coursePauses.endDate,v.startDate))).limit(1);
  if(overlap.length) throw new Error("Periode jeda bertumpang tindih.");
  const [sessions,makeups]=await Promise.all([
   tx.select({id:classSessions.id,kelasId:classSessions.kelasId,date:classSessions.scheduledDate}).from(classSessions).where(and(inArray(classSessions.kelasId,ids),ne(classSessions.status,"cancelled"),gte(classSessions.scheduledDate,v.startDate),lte(classSessions.scheduledDate,v.endDate))),
   tx.select({id:makeupSessions.id,kelasId:makeupSessions.kelasId,date:makeupSessions.scheduledDate}).from(makeupSessions).where(and(inArray(makeupSessions.kelasId,ids),ne(makeupSessions.status,"cancelled"),gte(makeupSessions.scheduledDate,v.startDate),lte(makeupSessions.scheduledDate,v.endDate)))]);
  const conflicts=[...sessions,...makeups];
  if(conflicts.length&&!v.acknowledge) return {saved:false,conflicts};
  for(const kelasId of ids){const id=crypto.randomUUID();await tx.insert(coursePauses).values({id,kelasId,startDate:v.startDate,endDate:v.endDate,reason:v.reason,createdBy:session.user.id});
   await writeAuditLog({userId:session.user.id,aksi:"COURSE_PAUSE_CREATED",entitasType:"course_pause",entitasId:id,detail:{kelasId,startDate:v.startDate,endDate:v.endDate,conflictCount:conflicts.length}},tx);}
  return {saved:true,conflicts};
 });
 if(result.saved) refresh();return result;
}
export async function cancelCoursePause(id:string){
 const session=await requirePermission("jadwalPelatihan","manage");
 await db.transaction(async tx=>{const rows=await tx.update(coursePauses).set({cancelledAt:new Date(),cancelledBy:session.user.id}).where(and(eq(coursePauses.id,id),isNull(coursePauses.cancelledAt))).returning({id:coursePauses.id});
 if(!rows.length)throw new Error("Jeda sudah dibatalkan.");
 await writeAuditLog({userId:session.user.id,aksi:"COURSE_PAUSE_CANCELLED",entitasType:"course_pause",entitasId:id},tx);});refresh();
}
