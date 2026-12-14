import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { bigint, date, doublePrecision, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { db, type DB, type DBTransaction } from "@/server/db";
import { users } from "@/server/db/schema";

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
export async function gpsTable(from:string,to:string,userId?:string) {
  const events = await db.select({ name:users.namaLengkap, event:gpsEvents })
    .from(gpsEvents).innerJoin(users,eq(users.id,gpsEvents.userId))
    .where(and(gte(gpsEvents.workDate,from),lte(gpsEvents.workDate,to),retained,
      userId === undefined ? eq(users.isActive,true) : eq(gpsEvents.userId,userId)))
    .orderBy(desc(gpsEvents.workDate),asc(users.namaLengkap),asc(gpsEvents.id));
  return {
    columns:["Pegawai","Tanggal kerja","Waktu WIB","Aktivitas","Mode","Akurasi (m)","Lokasi","Keterangan"],
    rows:events.map(({name,event:e})=>[name ?? "—",e.workDate,
      new Date(e.recordedAt.getTime()+25200000).toISOString().slice(0,19).replace("T"," "),
      labels[e.action] ?? e.action,e.mode.replace("_"," ").toUpperCase(),Math.ceil(e.accuracy),
      "https://www.google.com/maps/search/?api=1&query="+e.latitude+","+e.longitude,e.note ?? ""]),
  };
}
