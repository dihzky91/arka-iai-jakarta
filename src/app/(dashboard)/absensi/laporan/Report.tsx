"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { attendanceReport } from "@/server/actions/absensi";
import { legend, type ReportTable, type ReportView } from "@/lib/attendance-report";

type Props = {
  locationAll:boolean; exportLocation:boolean;
  mine:boolean; all:boolean; matrix:boolean; anomaly:boolean;
  exportMine:boolean; exportAll:boolean; period:{start:string;end:string};
};
const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-sm";
export default function Report(p:Props) {
  const [scope,setScope] = useState(p.mine?"mine":"all");
  const [view,setView] = useState<ReportView | "gps">("detail");
  const [from,setFrom] = useState(p.period.start);
  const [to,setTo] = useState(p.period.end);
  const [table,setTable] = useState<ReportTable|null>(null);
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const [page,setPage] = useState(0);
  const size = 31;
  const valid = !!from && !!to && to>=from && Date.parse(to)-Date.parse(from)<=30*86400000;
  const allowed = (scope==="mine"?p.exportMine:p.exportAll) && (view!=="gps" || p.exportLocation);
  async function run(download:boolean) {
    if (!valid || busy) return;
    setBusy(download?"Menyiapkan Excel…":"Memuat laporan…");
    setError("");
    try {
      const result = await attendanceReport({scope,view,from,to,download});
      if (result.table) {
        setTable(result.table);
        setPage(0);
      } else if (result.file) {
        const bytes = Uint8Array.from(atob(result.file), c=>c.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
        const a = document.createElement("a");
        a.href=url;
        a.download=["ARKA",view,scope,from,to].join("-")+".xlsx";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
    } catch {
      setTable(null);
      setError("Laporan gagal diproses. Periksa akses dan koneksi, lalu coba lagi.");
    } finally { setBusy(""); }
  }
  return <div className="min-w-0 space-y-4">
    <Link href="/absensi" className="inline-flex items-center gap-2 text-sm text-primary"><ArrowLeft className="size-4"/>Absensi</Link>
    <form className="space-y-3 rounded-2xl border bg-card p-4" onChange={()=>{setTable(null);setError("");}} onSubmit={e=>{e.preventDefault();void run(false);}}>
      <fieldset disabled={!!busy} className="grid min-w-0 grid-cols-2 gap-3 text-sm font-medium xl:grid-cols-4">
        <label className="col-span-2 xl:col-span-1">Cakupan
          <select className={field} value={scope} onChange={e=>{setScope(e.target.value);if(view==="gps" && e.target.value==="all" && !p.locationAll)setView("detail");}}>
            {p.mine && <option value="mine">Absensi saya</option>}
            {p.all && <option value="all">Semua pegawai</option>}
          </select>
        </label>
        <label className="col-span-2 xl:col-span-1">Jenis laporan
          <select className={field} value={view} onChange={e=>setView(e.target.value as ReportView | "gps")}>
            <option value="detail">Detail harian</option>
            {(scope==="mine" || p.locationAll) && <option value="gps">Lokasi & aktivitas GPS</option>}
            {p.matrix && <option value="matrix">Matriks kehadiran</option>}
            {p.anomaly && <option value="anomaly">Anomali</option>}
          </select>
        </label>
        <label className="min-w-0">Dari<input type="date" required className={field} value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label className="min-w-0">Sampai<input type="date" required className={field} value={to} onChange={e=>setTo(e.target.value)}/></label>
      </fieldset>
      <p className="text-xs text-muted-foreground">{valid?"Maksimal 31 hari, termasuk tanggal awal dan akhir.":"Pilih rentang tanggal berurutan hingga 31 hari."}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 flex-1 sm:flex-none" disabled={!valid||!!busy} type="submit">Tampilkan</Button>
        {allowed && <Button className="min-h-11 flex-1 sm:flex-none" type="button" variant="outline" disabled={!valid||!!busy} onClick={()=>void run(true)}><Download className="size-4"/>Ekspor Excel</Button>}
      </div>
    </form>
    <div role="status" className="text-sm">{busy || error || (table ? table.rows.length+" baris" : "")}</div>
    {view==="gps" && <p className="text-xs text-muted-foreground">Lokasi dicatat saat tindakan dilakukan. Riwayat tersedia sejak fitur aktif, maksimal 12 bulan. Membuka peta membagikan koordinat ke Google Maps.</p>}
    {view==="matrix" && <p className="text-xs leading-5 text-muted-foreground">{legend}</p>}
    {view==="anomaly" && <p className="text-sm text-muted-foreground">Tanda untuk ditinjau. Status kehadiran tidak berubah.</p>}
    {table && (table.rows.length===0 ? <p>Tidak ada data yang cocok untuk periode ini.</p> : <>
      <div className="max-h-[60vh] max-w-full overflow-auto rounded-xl border bg-card" tabIndex={0}>
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="sticky top-0 z-20 bg-muted"><tr>{table.columns.map((c,i)=><th key={c} scope="col" className={i?"p-3":"sticky left-0 bg-muted p-3"}>{c}</th>)}</tr></thead>
          <tbody>{table.rows.slice(page*size,(page+1)*size).map((row,i)=><tr key={i} className="border-t">
            {row.map((v,j)=>j===0?<th key={j} scope="row" className="sticky left-0 max-w-36 whitespace-normal break-words bg-card p-3 font-medium">{v}</th>:<td key={j} className="p-3">{view==="gps" && j===6 && typeof v==="string" && v.startsWith("https://www.google.com/maps/") ? <a href={v} target="_blank" rel="noopener noreferrer" className="text-primary underline">Lihat lokasi</a> : v===""?"—":v}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      {table.rows.length>size && <div className="flex items-center justify-between gap-2 text-sm">
        <Button variant="outline" disabled={!page} onClick={()=>setPage(page-1)}>Sebelumnya</Button>
        {page+1} / {Math.ceil(table.rows.length/size)}
        <Button variant="outline" disabled={(page+1)*size>=table.rows.length} onClick={()=>setPage(page+1)}>Berikutnya</Button>
      </div>}
    </>)}
  </div>;
}
