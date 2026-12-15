"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Settings, CalendarDays, Users } from "lucide-react";
import { GenerateSaldoForm } from "./GenerateSaldoForm";
import { CutiBersamaManager } from "./CutiBersamaManager";
import { KelolaSaldoTable } from "./KelolaSaldoTable";
import { KonfigurasiCutiForm } from "./KonfigurasiCutiForm";

export function KelolaSaldoCutiPage() {
  const currentYear = new Date().getFullYear();
  const allowedYears = [currentYear, currentYear + 1];
  const [settingsYear, setSettingsYear] = useState(currentYear);

  return (
    <Tabs defaultValue="saldo" className="space-y-4">
      <TabsList>
        <TabsTrigger value="saldo">
          <Users className="mr-2 h-4 w-4" />
          Saldo Karyawan
        </TabsTrigger>
        <TabsTrigger value="cuti-bersama">
          <CalendarDays className="mr-2 h-4 w-4" />
          Cuti Bersama
        </TabsTrigger>
        <TabsTrigger value="pengaturan">
          <Settings className="mr-2 h-4 w-4" />
          Pengaturan & Generate
        </TabsTrigger>
      </TabsList>

      <TabsContent value="saldo">
        <KelolaSaldoTable />
      </TabsContent>

      <TabsContent value="cuti-bersama">
        <CutiBersamaManager />
      </TabsContent>

      <TabsContent value="pengaturan" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-4 py-3">
          <div>
            <p className="text-sm font-medium text-foreground">
              Tahun Konfigurasi & Generate Saldo
            </p>
            <p className="text-xs text-muted-foreground">
              Langkah 1: Simpan konfigurasi kuota & approval · Langkah 2: Generate atau sync saldo karyawan (tahun berjalan / tahun depan).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="settings-year" className="text-xs text-muted-foreground">
              Tahun
            </Label>
            <Select
              value={String(settingsYear)}
              onValueChange={(val) => setSettingsYear(Number(val))}
            >
              <SelectTrigger id="settings-year" className="h-9 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {allowedYears.map((yr) => (
                  <SelectItem key={yr} value={String(yr)}>
                    {yr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <KonfigurasiCutiForm
              tahun={settingsYear}
              onYearChange={setSettingsYear}
              showYearInput={false}
            />
          </div>
          <div className="lg:col-span-5">
            <GenerateSaldoForm
              tahun={settingsYear}
              onYearChange={setSettingsYear}
              showYearInput={false}
            />
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}
