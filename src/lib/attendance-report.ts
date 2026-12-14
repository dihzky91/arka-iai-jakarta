import type { EffectiveAttendanceRowDto as Row } from "@/server/actions/absensi";

export type ReportView = "detail" | "matrix" | "anomaly";
export type ReportTable = { columns: string[]; rows: (string | number)[][] };

const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function timestamp(at: string | null) {
  if (!at) return "";
  const date = new Date(at);
  return new Date(date.getTime() + 25200000).toISOString().slice(0,10) + " " + time.format(date);
}

function code(r: Row) {
  if (r.checkIn.at) {
    const mode = r.modeKerja === "dinas_luar" ? "DL" : r.modeKerja === "wfh" ? "WFH" : "H";
    return mode + (r.lateMinutes > 0 ? "+T" : "");
  }
  if (r.checkOut.at) return "?";
  switch (r.status) {
    case "cuti": return "C";
    case "sakit": return "S";
    case "izin": return "I";
    case "alpha": return "A";
    default: return ["off", "holiday"].includes(r.schedule.state) ? "L" : "—";
  }
}

export const legend = "H hadir WFO · WFH kerja dari rumah · DL dinas luar · +T terlambat · C cuti · S sakit · I izin · A alpa tercatat · L libur · ? hanya pulang · — tanpa catatan";

export function buildTable(data: Row[], dates: string[], view: ReportView, now: number): ReportTable {
  if (view === "matrix") {
    const users = new Map<string, { name: string; cells: Map<string,string>; count: number }>();
    for (const r of data) {
      const user = users.get(r.userId) ?? {name:r.namaUser, cells:new Map<string,string>(), count:0};
      user.cells.set(r.workDate, code(r));
      if (r.checkIn.at) user.count++;
      users.set(r.userId, user);
    }
    return {columns:["Pegawai", ...dates, "Hari masuk"], rows:Array.from(users.values(), u =>
      [u.name, ...dates.map(d => u.cells.get(d) ?? "—"), u.count])};
  }
  const anomaly = view === "anomaly";
  const columns = ["Pegawai","Tanggal kerja","Masuk WIB","Pulang WIB","Status","Mode","Terlambat (menit)"];
  if (anomaly) columns.push("Perlu ditinjau");
  const rows: ReportTable["rows"] = [];
  for (const r of data) {
    const start = r.checkIn.at, end = r.checkOut.at;
    const issues: string[] = [];
    if (anomaly) {
      if (r.conflictReason) issues.push("Konflik data");
      if (end && !start) issues.push("Pulang tanpa masuk");
      if (start && end && Date.parse(end) < Date.parse(start)) issues.push("Urutan waktu terbalik");
      const s = r.schedule;
      const scheduledEnd = s.state === "scheduled" && s.endTime
        ? Date.parse(r.workDate+"T"+s.endTime.slice(0,5)+":00+07:00") + (s.endDayOffset ?? 0)*86400000
        : NaN;
      if (start && !end && (Number.isFinite(scheduledEnd) ? now > scheduledEnd : now-Date.parse(start)>86400000))
        issues.push("Belum tercatat pulang");
      if (!start && !end && !r.status && now > scheduledEnd) issues.push("Jadwal berakhir tanpa absensi");
      if (start && ["off","holiday"].includes(s.state)) issues.push("Hadir di hari libur");
      if (!issues.length) continue;
    }
    rows.push([r.namaUser,r.workDate,timestamp(start),timestamp(end),r.status?.replaceAll("_"," ") ?? "—",
      start || end ? r.modeKerja.replaceAll("_"," ").toUpperCase() : "—",r.lateMinutes,
      ...(anomaly ? [issues.join(", ")] : [])]);
  }
  return {columns,rows};
}
