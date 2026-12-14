import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { bigint, date, doublePrecision, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { db, type DB, type DBTransaction } from "@/server/db";
import { areaName } from "./attendance-area";
import { haversineDistanceMeters } from "@/lib/absensi-utils";
import { absensiLocations, users } from "@/server/db/schema";

export const gpsEvents = pgTable("attendance_gps_events", {
  id: bigint("id",{mode:"number"}).primaryKey().generatedAlwaysAsIdentity(),
  userId: text("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),
  workDate: date("work_date").notNull(),
  recordId: text("record_id").notNull(),
  action: text("action").notNull(),
  mode: text("mode").notNull(),
  recordedAt: timestamp("recorded_at",{withTimezone:true}).notNull().defaultNow(),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  accuracy: doublePrecision("accuracy").notNull(),
  note: text("note"),
});

const retained = sql`${gpsEvents.recordedAt} >= now() - interval '12 months'`;
export async function tripState(executor: DB | DBTransaction, userId:string, date:string) {
  const [event] = await executor.select({ id:gpsEvents.id, action:gpsEvents.action, recordId:gpsEvents.recordId })
    .from(gpsEvents).where(and(eq(gpsEvents.userId,userId), eq(gpsEvents.workDate,date), retained,
      sql`${gpsEvents.action} not in ('task_in','task_out')`))
    .orderBy(desc(gpsEvents.id)).limit(1);
  return event && (event.action==="depart" || event.action==="arrive") ? event : null;
}

const labels: Record<string,string> = {
  in:"Masuk",out:"Pulang",depart:"Mulai dinas",arrive:"Tiba di tujuan",
  finish:"Selesai dinas",task_in:"Masuk penugasan",task_out:"Pulang penugasan",
};
export async function locationData(from:string,to:string,userId?:string) {
  const events = await db.select({ name:users.namaLengkap, event:gpsEvents })
    .from(gpsEvents).innerJoin(users,eq(users.id,gpsEvents.userId))
    .where(and(gte(gpsEvents.workDate,from),lte(gpsEvents.workDate,to),retained,
      userId === undefined ? eq(users.isActive,true) : eq(gpsEvents.userId,userId)))
    .orderBy(desc(gpsEvents.workDate),asc(users.namaLengkap),asc(gpsEvents.id));
  const offices=events.some(({event})=>event.mode==="wfo")
    ? await db.select().from(absensiLocations).where(eq(absensiLocations.isActive,true)) : [];
  const days=new Map<string, {start?:string;end?:string;startAccuracy?:number;endAccuracy?:number;startMap?:string;endMap?:string;trips:string[]}>();
  const columns=["Pegawai","Tanggal kerja","Waktu WIB","Aktivitas","Mode","Wilayah / kantor","Akurasi (m)","Peta","Keterangan"];
  const places=await Promise.all(events.map(async ({event:e})=>{
    const office=e.mode==="wfo"?offices.map(o=>({o,d:haversineDistanceMeters(e.latitude,e.longitude,o.lat,o.lng)}))
      .filter(({o,d})=>d<=o.radiusMeter).sort((a,b)=>a.d-b.d)[0]?.o.namaLokasi:null;
    return office || await areaName(e.latitude,e.longitude);
  }));
  const rows=events.map(({name,event:e},i)=>{
    const key=e.userId+":"+e.workDate;
    if(!days.has(key)) days.set(key,{trips:[]});
    const day=days.get(key)!;
    const place=places[i]!;
    const url="https://www.google.com/maps/search/?api=1&query="+e.latitude+","+e.longitude;
    const at=new Date(e.recordedAt.getTime()+25200000).toISOString().slice(0,19).replace("T"," ");
    const accuracy=Math.ceil(e.accuracy);
    if(e.action==="in") Object.assign(day,{start:place,startAccuracy:accuracy,startMap:url});
    if(e.action==="out") Object.assign(day,{end:place,endAccuracy:accuracy,endMap:url});
    if(["depart","arrive","finish"].includes(e.action)) day.trips.push(at.slice(11,16)+" "+labels[e.action]+" · "+place);
    return [name ?? "—",e.workDate,at,labels[e.action] ?? e.action,e.mode.replace("_"," ").toUpperCase(),place,
      accuracy,url,e.note ?? ""];
  });
  return {table:{columns,rows},days};
}
