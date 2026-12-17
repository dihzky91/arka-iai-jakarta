"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDateDraft, formatIndonesianDate, parseIndonesianDate, validOperationalDate } from "@/lib/date-input-id";

export function DateInputId({id, value, onChange, min, max, required=false}: {
  id:string; value:string; onChange:(value:string)=>void; min?:string; max?:string; required?:boolean;
}) {
  const [open,setOpen]=useState(false);
  const [candidate,setCandidate]=useState("");
  const [touched,setTouched]=useState(false);
  const iso=parseIndonesianDate(value);
  const valid=!!iso&&(!min||iso>=min)&&(!max||iso<=max);
  const error=touched&&((required&&!value)||(!!value&&!valid));
  return <div className="space-y-1">
    <div className="flex min-w-0 items-center gap-2">
      <Input id={id} type="text" value={value} inputMode="numeric" placeholder="DD/MM/YYYY" maxLength={10}
        autoComplete="off" required={required} aria-invalid={error} aria-describedby={error?id+"-error":undefined}
        onChange={e=>onChange(formatDateDraft(e.target.value))} onBlur={()=>setTouched(true)} className="min-w-0 flex-1 text-base sm:text-sm" />
      <Popover open={open} onOpenChange={v=>{setOpen(v);if(v)setCandidate(iso??"");}}>
        <PopoverTrigger asChild><Button type="button" variant="outline" size="icon" className="size-10 shrink-0" aria-label="Pilih tanggal dari kalender"><CalendarDays className="size-4"/></Button></PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-2">
          <label htmlFor={id+"-picker"} className="text-sm font-medium">Pilih tanggal</label>
          <Input id={id+"-picker"} type="date" value={candidate} min={min} max={max} onChange={e=>setCandidate(e.target.value)}/>
          <Button type="button" className="w-full" disabled={!validOperationalDate(candidate)||!!(min&&candidate<min)||!!(max&&candidate>max)} onClick={()=>{onChange(formatIndonesianDate(candidate));setTouched(true);setOpen(false);}}>Gunakan tanggal</Button>
        </PopoverContent>
      </Popover>
    </div>
    {error&&<p id={id+"-error"} className="text-xs text-destructive">Masukkan tanggal lengkap dan valid dalam format DD/MM/YYYY.</p>}
  </div>;
}
