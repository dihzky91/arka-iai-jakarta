"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createAbsenceReport, recordAbsenceReturn, reviewAbsenceReport, uploadAbsenceEvidence, type listAbsenceReports } from "@/server/actions/absence";

type Data = Awaited<ReturnType<typeof listAbsenceReports>>;
const statusLabel = {pending:"Menunggu verifikasi",approved:"Terverifikasi",rejected:"Ditolak"};
const evidenceLabel={optional:"Opsional",complete:"Sudah dilampirkan",pending:"Menunggu surat dokter",review_required:"Melewati tenggat – perlu review"};

export function AbsenceReportPanel({data, view="sakit"}:{data:Data; view?:"sakit"|"izin"|"history"|"review"}) {
  const router=useRouter();
  const [kind,setKind]=useState<"sakit"|"izin">(view==="izin"?"izin":"sakit");
  const [from,setFrom]=useState(data.today);
  const [to,setTo]=useState(data.today);
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [returns,setReturns]=useState<Record<string,string>>({});
  async function run(fn:()=>Promise<void>, success:string) {
    if(busy)return;setBusy(true);
    try{await fn();toast.success(success);router.refresh();}
    catch(e){toast.error(e instanceof Error?e.message:"Tidak dapat memproses laporan.");}
    finally{setBusy(false);}
  }
  function submit(e:FormEvent) {
    e.preventDefault();
    void run(async()=>{await createAbsenceReport({kind,startDate:from,endDate:to,reason});setReason("");},"Laporan disimpan.");
  }
  const reviewing = view==="review" && data.canReview;
  const visibleRows = data.rows.filter(r => reviewing ? r.userId!==data.userId : r.userId===data.userId);
  return <div className="space-y-4">
    <Button asChild variant="outline"><Link href="/absensi">Kembali ke Absensi</Link></Button>
    <nav aria-label="Tampilan ketidakhadiran" className="flex flex-wrap gap-2">
      <Button asChild variant={view==="sakit"||view==="izin"?"default":"outline"}><Link href="/absensi/ketidakhadiran?view=sakit">Lapor Sakit / Izin</Link></Button>
      <Button asChild variant={view==="history"?"default":"outline"}><Link href="/absensi/ketidakhadiran?view=history">Riwayat Laporan</Link></Button>
      {data.canReview&&<Button asChild variant={reviewing?"default":"outline"}><Link href="/absensi/ketidakhadiran?view=review">Verifikasi</Link></Button>}
    </nav>
    {view!=="history"&&!reviewing&&<Card><CardHeader><CardTitle>Laporkan ketidakhadiran</CardTitle></CardHeader>
      <CardContent><form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant={kind==="sakit"?"default":"outline"} onClick={()=>setKind("sakit")}>Lapor Sakit</Button>
          <Button type="button" variant={kind==="izin"?"default":"outline"} onClick={()=>setKind("izin")}>Izin Tidak Masuk</Button>
        </div>
        <p className="text-sm text-muted-foreground">Boleh melapor menyusul hingga 30 hari. Sakit 2 hari kalender berturut-turut membutuhkan surat dokter, yang dapat menyusul hingga 3 hari kerja setelah kembali.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="absence-start">Mulai</Label><Input id="absence-start" type="date" required value={from} max={data.today} onChange={e=>setFrom(e.target.value)}/></div>
          <div className="space-y-1"><Label htmlFor="absence-end">Selesai</Label><Input id="absence-end" type="date" required value={to} min={from} onChange={e=>setTo(e.target.value)}/></div>
        </div>
        <Label htmlFor="absence-reason">Keterangan singkat</Label><Textarea id="absence-reason" value={reason} onChange={e=>setReason(e.target.value)} required minLength={3} maxLength={1000} placeholder="Tidak perlu mencantumkan diagnosis medis."/>
        <Button type="submit" disabled={busy}>Kirim laporan</Button>
      </form></CardContent>
    </Card>}
    <h2 className="font-semibold">{reviewing?"Verifikasi Ketidakhadiran":"Laporan saya"}</h2>
    {!visibleRows.length&&<p className="text-sm text-muted-foreground">Belum ada laporan.</p>}
    {visibleRows.map(r=><Card key={r.id}><CardContent className="space-y-3 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-medium">{r.kind==="sakit"?"Sakit":"Izin Tidak Masuk"} · {r.name}</p><p className="text-xs text-muted-foreground">{r.startDate} – {r.endDate} · {r.workDates.length} hari kerja</p></div>
        <Badge variant="outline">{statusLabel[r.status]}</Badge>
      </div>
      <p className="text-sm">{r.reason}</p>
      {r.reviewNote&&<p className="text-sm text-muted-foreground">Catatan verifikasi: {r.reviewNote}</p>}
      {r.kind==="sakit"&&<div className="space-y-2 text-sm">
        <p>Surat dokter: {evidenceLabel[r.evidenceState]}{r.evidenceDueDate&&` · Tenggat ${r.evidenceDueDate}`}</p>
        {r.evidenceUrl&&<a className="text-primary underline" href={r.evidenceUrl} target="_blank" rel="noreferrer">Lihat surat dokter</a>}
        {r.userId===data.userId&&r.status!=="rejected"&&!r.evidenceUrl&&<form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);void run(()=>uploadAbsenceEvidence(r.id,fd),"Lampiran disimpan.");}}>
          <Input aria-label="Surat dokter" type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required/><Button size="sm" type="submit" disabled={busy}>Unggah surat</Button>
        </form>}
        {r.actualReturnDate?<p>Kembali bekerja: {r.actualReturnDate}</p>:r.userId===data.userId&&r.status!=="rejected"&&<div className="space-y-1">
          <Label htmlFor={`return-${r.id}`}>Tanggal kembali bekerja</Label>
          <div className="flex flex-wrap gap-2"><Input id={`return-${r.id}`} type="date" max={data.today} value={returns[r.id]??""} onChange={e=>setReturns(prev=>({...prev,[r.id]:e.target.value}))}/>
          <Button size="sm" disabled={busy||!returns[r.id]} onClick={()=>void run(()=>recordAbsenceReturn(r.id,returns[r.id]??""),"Tanggal kembali dicatat.")}>Catat kembali</Button></div>
        </div>}
      </div>}
      {data.canReview&&r.userId!==data.userId&&r.status==="pending"&&<div className="space-y-2 border-t pt-3">
        <Textarea aria-label="Catatan verifikasi" placeholder="Catatan verifikasi (wajib jika menolak)" value={notes[r.id]??""} onChange={e=>setNotes(prev=>({...prev,[r.id]:e.target.value}))}/>
        <div className="flex gap-2"><Button disabled={busy} onClick={()=>void run(()=>reviewAbsenceReport(r.id,"approved",notes[r.id]??""),"Laporan terverifikasi.")}>Verifikasi</Button>
        <Button variant="outline" disabled={busy||(notes[r.id]??"").trim().length<3} onClick={()=>void run(()=>reviewAbsenceReport(r.id,"rejected",notes[r.id]??""),"Laporan ditolak.")}>Tolak</Button></div>
      </div>}
    </CardContent></Card>)}
  </div>;
}
