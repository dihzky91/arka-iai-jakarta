import {and,eq,gte,isNull,lte,ne,or} from "drizzle-orm";
import Link from "next/link";
import {db} from "@/server/db";
import {coursePauses,kelasPelatihan,programs} from "@/server/db/schema";
import {addDaysToIsoDate,getTodayIsoInJakarta} from "@/lib/utils";
import {getCurrentUserAccess} from "@/server/actions/auth";
import {isCoursePauseProgram, intersectsCoursePause} from "@/lib/course-pause-policy";

export async function CoursePauseNotice({from,to,kelasId}:{from?:string;to?:string;kelasId?:string}){
 const access=await getCurrentUserAccess();
 if(!access||(!access.isSuperAdmin&&!access.capabilities.includes("jadwal_pelatihan:view")&&!access.capabilities.includes("jadwal_ujian:view")&&!access.capabilities.includes("course_logbook:view")))return null;
 const start=from??getTodayIsoInJakarta(new Date()),end=to??addDaysToIsoDate(start,7);
 const rows=await db.select({id:coursePauses.id,kelasId:coursePauses.kelasId,name:kelasPelatihan.namaKelas,start:coursePauses.startDate,end:coursePauses.endDate}).from(coursePauses).leftJoin(kelasPelatihan,eq(kelasPelatihan.id,coursePauses.kelasId)).where(and(isNull(coursePauses.cancelledAt),or(isNull(coursePauses.kelasId),ne(kelasPelatihan.status,"cancelled")),kelasId?or(isNull(coursePauses.kelasId),eq(coursePauses.kelasId,kelasId)):undefined,lte(coursePauses.startDate,end),gte(coursePauses.endDate,addDaysToIsoDate(start,-1))));
 let visible=rows;
 if(kelasId && rows.some(r=>!r.kelasId)){
  const [course]=await db.select({status:kelasPelatihan.status,startDate:kelasPelatihan.startDate,endDate:kelasPelatihan.endDate,code:programs.code,name:programs.name}).from(kelasPelatihan).innerJoin(programs,eq(programs.id,kelasPelatihan.programId)).where(eq(kelasPelatihan.id,kelasId)).limit(1);
  visible=rows.filter(r=>r.kelasId || (course && isCoursePauseProgram(course.code,course.name) && intersectsCoursePause(course,r.start,r.end)));
 }
 if(!visible.length)return null;
 return <section className="mb-4 rounded-2xl border bg-card p-4 space-y-2"><h2 className="text-sm font-semibold">Jeda Kegiatan Kursus</h2>{visible.map(r=><div key={r.id} className="text-sm"><Link className="font-medium hover:underline" href={r.kelasId?"/jadwal-otomatis/"+r.kelasId:"/jadwal-otomatis"}>{r.name??"Seluruh kursus (Brevet AB, C, BFA)"}</Link><p className="text-muted-foreground">{r.start} – {r.end} · Aktif kembali {addDaysToIsoDate(r.end,1)}</p></div>)}</section>;
}
