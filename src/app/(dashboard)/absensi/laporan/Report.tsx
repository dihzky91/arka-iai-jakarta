"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { attendanceReport } from "@/server/actions/absensi";
import { addDaysToIsoDate, getTodayIsoInJakarta, getWeekdayInJakarta } from "@/lib/utils";
import { legend, type ReportTable, type ReportView } from "@/lib/attendance-report";

type Props = {
  locationAll:boolean; exportLocation:boolean;
  mine:boolean; all:boolean; matrix:boolean; anomaly:boolean;
  exportMine:boolean; exportAll:boolean; period:{start:string;end:string};
};
const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-sm";
export default function Report(p:Props) {
  const [scope,setScope] = useState(p.mine?"mine":"all");
  const [view,setView] = useState<ReportView | "gps" | "full">("full");
  const [from,setFrom] = useState(p.period.start);
  const [to,setTo] = useState(p.period.end);
  const [tables,setTables] = useState<Record<string,ReportTable>|null>(null);
  const [section,setSection]=useState("");
  const table=tables?.[section];
  const [preset,setPreset]=useState("Bulan ini");
  function pick(value:string){
    setPreset(value);
    const now=new Date(),today=getTodayIsoInJakarta(now);
    const monday=addDaysToIsoDate(today,-((getWeekdayInJakarta(now)+6)%7));
    const last=addDaysToIsoDate(p.period.start,-1);
    const ranges:Record<string,[string,string]>={
      "Hari ini":[today,today],"Minggu ini":[monday,addDaysToIsoDate(monday,6)],
      "Bulan ini":[p.period.start,p.period.end],"Bulan lalu":[last.slice(0,7)+"-01",last],
    };
    const range=ranges[value];
    if(range){setFrom(range[0]);setTo(range[1]);}
  }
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
      if (result.tables) {
        setTables(result.tables);
        setSection(Object.keys(result.tables)[0]??"");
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
      setTables(null);
      setError("Laporan gagal diproses. Periksa akses dan koneksi, lalu coba lagi.");
    } finally { setBusy(""); }
  }
  function cell(v:string|number,j:number) {
    if(table?.columns[j]?.startsWith("Peta") && typeof v==="string" && v.startsWith("https://www.google.com/maps/search/?api=1&query="))
      return <a href={v} target="_blank" rel="noopener noreferrer" className="text-primary underline">Buka peta</a>;
    return v===""?"—":v;
  }
  return <div className="min-w-0 max-w-full space-y-4 pb-16">
    <Link href="/absensi" className="inline-flex items-center gap-2 text-sm text-primary"><ArrowLeft className="size-4"/>Absensi</Link>
    <form className="space-y-3 rounded-2xl border bg-card p-4" onChange={()=>{setTables(null);setError("");}} onSubmit={e=>{e.preventDefault();void run(false);}}>
      <fieldset disabled={!!busy} className="grid min-w-0 grid-cols-2 gap-3 text-sm font-medium xl:grid-cols-4">
        <label className="col-span-2">Cakupan
          <select className={field} value={scope} onChange={e=>{setScope(e.target.value);if(view==="gps" && e.target.value==="all" && !p.locationAll)setView("detail");}}>
            {p.mine && <option value="mine">Absensi saya</option>}
            {p.all && <option value="all">Semua pegawai</option>}
          </select>
        </label>
        <label className="col-span-2">Jenis laporan
          <select className={field} value={view} onChange={e=>setView(e.target.value as ReportView | "gps" | "full")}>
            <option value="full">Laporan lengkap</option>
            <option value="detail">Detail harian</option>
            {(scope==="mine" || p.locationAll) && <option value="gps">Lokasi & aktivitas GPS</option>}
            {p.matrix && <option value="matrix">Matriks kehadiran</option>}
            {p.anomaly && <option value="anomaly">Anomali</option>}
          </select>
        </label>
        <label className="col-span-2 xl:col-span-4">Periode
          <select className={field} value={preset} onChange={e=>pick(e.target.value)}>
            {["Hari ini","Minggu ini","Bulan ini","Bulan lalu","Periode khusus"].map(x=><option key={x}>{x}</option>)}
          </select>
        </label>
        <label className="min-w-0 xl:col-span-2">Dari<input type="date" required className={field} value={from} onChange={e=>{setPreset("Periode khusus");setFrom(e.target.value);}}/></label>
        <label className="min-w-0 xl:col-span-2">Sampai<input type="date" required className={field} value={to} onChange={e=>{setPreset("Periode khusus");setTo(e.target.value);}}/></label>
      </fieldset>
      <p className="text-xs text-muted-foreground">{valid?"Maksimal 31 hari, termasuk tanggal awal dan akhir.":"Pilih rentang tanggal berurutan hingga 31 hari."}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 flex-1 sm:flex-none" disabled={!valid||!!busy} type="submit">Tampilkan</Button>
        {allowed && <Button className="min-h-11 flex-1 sm:flex-none" type="button" variant="outline" disabled={!valid||!!busy} onClick={()=>void run(true)}><Download className="size-4"/>Ekspor Excel</Button>}
      </div>
    </form>
    {view==="full" && <p className="text-xs leading-5 text-muted-foreground">Satu file Excel berisi semua bagian yang diizinkan. {allowed && (scope==="mine" || p.locationAll) && p.exportLocation ? "Termasuk lokasi GPS. Bagikan hanya kepada pihak berwenang." : "Ekspor tidak menyertakan GPS."}</p>}
    {tables && view==="full" && <label className="block text-sm font-medium">Bagian laporan
      <select className={field} value={section} onChange={e=>{setSection(e.target.value);setPage(0);}}>
        {Object.entries(tables).map(([key,t])=><option key={key} value={key}>{key} ({t.rows.length})</option>)}
      </select>
    </label>}
    <div role="status" className="text-sm">{busy || error || (table ? table.rows.length+" baris" : "")}</div>
    {(section==="Lokasi GPS" || (section==="Detail Harian" && tables?.["Lokasi GPS"])) && <p className="text-xs text-muted-foreground">Wilayah perkiraan berdasarkan batas administratif Cahya DSN. Lokasi dicatat saat tindakan dilakukan. Riwayat tersedia sejak fitur aktif, maksimal 12 bulan. Membuka peta membagikan koordinat ke Google Maps.</p>}
    {section==="Matriks" && <p className="text-xs leading-5 text-muted-foreground">{legend}</p>}
    {section==="Anomali" && <p className="text-sm text-muted-foreground">Tanda untuk ditinjau. Status kehadiran tidak berubah.</p>}
    {table && (table.rows.length===0 ? <p>Tidak ada data yang cocok untuk periode ini.</p> : <>
      <div className="space-y-3 md:hidden">
        {table.rows.slice(page*size,(page+1)*size).map((row,i)=><details key={section+page+"-"+i} open={i===0} className="rounded-xl border bg-card p-3">
          <summary className="cursor-pointer text-sm font-semibold">
            {row[0]} {table.columns[1]==="Tanggal kerja" && <span className="ml-1 font-normal">{row[1]}</span>}
            {section==="Lokasi GPS" && <span className="mt-1 block text-xs font-normal leading-5">{row[3]} · {String(row[2]).slice(11)} WIB<br/>{row[5]}</span>}
          </summary>
          <dl className="mt-3 divide-y text-sm">{row.map((v,j)=>j>0 && <div key={j} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 py-2">
            <dt className="text-muted-foreground">{table.columns[j]}</dt><dd className="break-words text-right">{cell(v,j)}</dd>
          </div>)}</dl>
        </details>)}
      </div>
      <div className="hidden max-h-[60vh] max-w-full overflow-auto rounded-xl border bg-card md:block" tabIndex={0}>
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="sticky top-0 z-20 bg-muted"><tr>{table.columns.map((c,i)=><th key={c} scope="col" className={i===0?"sticky left-0 z-10 min-w-44 max-w-44 whitespace-normal bg-muted p-3":i===1 && c==="Tanggal kerja"?"sticky left-44 bg-muted p-3":"p-3"}>{c}</th>)}</tr></thead>
          <tbody>{table.rows.slice(page*size,(page+1)*size).map((row,i)=><tr key={i} className="border-t">
            {row.map((v,j)=>j===0?<th key={j} scope="row" className="sticky left-0 min-w-44 max-w-44 whitespace-normal break-words bg-card p-3 font-medium">{v}</th>:<td key={j} className={j===1 && table.columns[j]==="Tanggal kerja"?"sticky left-44 bg-card p-3":"max-w-72 whitespace-normal p-3"}>{cell(v,j)}</td>)}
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
