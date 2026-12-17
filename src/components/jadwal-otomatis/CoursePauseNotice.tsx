import {and,eq,gte,isNull,lte,ne} from "drizzle-orm";
import Link from "next/link";
import {db} from "@/server/db";
import {coursePauses,kelasPelatihan} from "@/server/db/schema";
import {addDaysToIsoDate,getTodayIsoInJakarta} from "@/lib/utils";
import {getCurrentUserAccess} from "@/server/actions/auth";

export async function CoursePauseNotice({from,to,kelasId}:{from?:string;to?:string;kelasId?:string}){
 const access=await getCurrentUserAccess();
 if(!access||(!access.isSuperAdmin&&!access.capabilities.includes("jadwal_pelatihan:view")&&!access.capabilities.includes("jadwal_ujian:view")&&!access.capabilities.includes("course_logbook:view")))return null;
 const start=from??getTodayIsoInJakarta(new Date()),end=to??addDaysToIsoDate(start,7);
 const rows=await db.select({id:coursePauses.id,kelasId:coursePauses.kelasId,name:kelasPelatihan.namaKelas,start:coursePauses.startDate,end:coursePauses.endDate}).from(coursePauses).innerJoin(kelasPelatihan,eq(kelasPelatihan.id,coursePauses.kelasId)).where(and(isNull(coursePauses.cancelledAt),ne(kelasPelatihan.status,"cancelled"),kelasId?eq(coursePauses.kelasId,kelasId):undefined,lte(coursePauses.startDate,end),gte(coursePauses.endDate,addDaysToIsoDate(start,-1))));
 if(!rows.length)return null;
 return <section className="mb-4 rounded-2xl border bg-card p-4 space-y-2"><h2 className="text-sm font-semibold">Jeda Kegiatan Kursus</h2>{rows.map(r=><div key={r.id} className="text-sm"><Link className="font-medium hover:underline" href={"/jadwal-otomatis/"+r.kelasId}>{r.name}</Link><p className="text-muted-foreground">{r.start} – {r.end} · Aktif kembali {addDaysToIsoDate(r.end,1)}</p></div>)}</section>;
}
