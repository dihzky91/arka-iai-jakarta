"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DateInputId } from "@/components/ui/date-input-id";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { parseIndonesianDate } from "@/lib/date-input-id";
import { addDaysToIsoDate, getTodayIsoInJakarta } from "@/lib/utils";
import { createCoursePause, cancelCoursePause, type listCoursePauses } from "@/server/actions/jadwal-otomatis/course-pauses";

type Row = Awaited<ReturnType<typeof listCoursePauses>>[number];
type Conflicts = Row["conflicts"];
function dateLabel(iso: string) { return iso.split("-").reverse().join("/"); }

function ConflictList({ conflicts }: { conflicts: Conflicts }) {
  if (!conflicts.length) return null;
  return <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-2">
    <p className="font-medium">{conflicts.length} sesi terjadwal dalam periode jeda. Jadwal tidak diubah otomatis.</p>
    <ul className="max-h-44 overflow-auto space-y-1">{conflicts.map(c => <li key={c.kind+c.id}>{dateLabel(c.date)} · {c.className} ({c.kind})</li>)}</ul>
  </div>;
}

export function CoursePausePanel({rows,canManage}:{rows:Row[];canManage:boolean}){
  const router = useRouter();
  const [open,setOpen] = useState(false), [start,setStart] = useState(""), [end,setEnd] = useState(""),
    [reason,setReason] = useState(""), [busy,setBusy] = useState(false), [conflicts,setConflicts] = useState<Conflicts>([]);
  const today = getTodayIsoInJakarta(new Date());
  const a = parseIndonesianDate(start), b = parseIndonesianDate(end);
  const valid = !!a && !!b && b >= a && reason.trim().length >= 3 && reason.trim().length <= 300;

  async function save() {
    if (!valid || !a || !b) return;
    setBusy(true);
    try {
      const r = await createCoursePause({startDate:a,endDate:b,reason,acknowledge:conflicts.length>0});
      if (!r.saved) {
        if (r.error) { toast.error(r.error); setConflicts([]); }
        else setConflicts(r.conflicts);
        return;
      }
      toast.success("Jeda seluruh kursus tercatat.");
      setOpen(false); setConflicts([]); setStart(""); setEnd(""); setReason(""); router.refresh();
    } catch { toast.error("Gagal menyimpan jeda. Coba lagi atau hubungi administrator."); }
    finally { setBusy(false); }
  }

  return <section className="rounded-2xl border bg-card p-4 space-y-3">
    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Jeda Kegiatan Kursus</h2>{canManage&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>setOpen(!open)}>{open?"Tutup":"Atur jeda"}</Button>}</div>
    {open&&<div className="space-y-3">
      <div className="rounded-lg bg-muted/50 p-3 text-sm"><p className="font-medium">Seluruh kelas kursus</p><p className="text-muted-foreground">Brevet AB, Brevet C, BFA</p></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label className="text-sm" htmlFor="course-pause-start">Mulai libur</label><DateInputId id="course-pause-start" value={start} onChange={v=>{setStart(v);setConflicts([]);}} required/></div>
        <div><label className="text-sm" htmlFor="course-pause-end">Terakhir libur</label><DateInputId id="course-pause-end" value={end} onChange={v=>{setEnd(v);setConflicts([]);}} min={a??undefined} required/></div>
      </div>
      <div><label className="text-sm" htmlFor="course-pause-reason">Keterangan</label><input id="course-pause-reason" className="w-full rounded border bg-background p-2 text-sm" maxLength={300} value={reason} onChange={e=>{setReason(e.target.value);setConflicts([]);}}/></div>
      {a&&b&&b>=a&&<p className="rounded-lg bg-muted/50 p-3 text-sm">Aktif kembali <strong>{dateLabel(addDaysToIsoDate(b,1))}</strong></p>}
      <ConflictList conflicts={conflicts}/>
      <Button disabled={busy||!valid} onClick={save}>{conflicts.length?"Konfirmasi tanpa mengubah sesi":"Simpan jeda kursus"}</Button>
    </div>}
    {rows.map(r=><div key={r.id} className="space-y-2 rounded-lg bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><div><strong>{r.namaKelas??"Seluruh kelas kursus"}</strong><p>{dateLabel(r.startDate)} – {dateLabel(r.endDate)} · {today>=r.startDate&&today<=r.endDate?"Sedang jeda":"Jadwal jeda"}</p><p className="text-muted-foreground">Aktif kembali {dateLabel(addDaysToIsoDate(r.endDate,1))} · {r.reason}</p></div>
      {canManage&&<Button size="sm" variant="ghost" disabled={busy} onClick={async()=>{if(!window.confirm("Batalkan penanda jeda ini? Jadwal sesi tidak berubah."))return;setBusy(true);try{if(await cancelCoursePause(r.id)){toast.success("Jeda dibatalkan.");router.refresh();}else toast.error("Jeda sudah dibatalkan.");}catch{toast.error("Gagal membatalkan jeda.");}finally{setBusy(false)}}}>Batalkan</Button>}</div>
      <ConflictList conflicts={r.conflicts}/>
    </div>)}
    {!rows.length&&<p className="text-sm text-muted-foreground">Tidak ada jeda aktif atau mendatang.</p>}
  </section>;
}
