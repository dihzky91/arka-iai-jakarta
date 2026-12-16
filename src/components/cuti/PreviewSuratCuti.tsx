"use client";

import { useState, useEffect } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Phone,
  ShieldCheck,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ArkaDigitalSeal } from "./ArkaDigitalSeal";
import { getDataSuratCuti, type DataSuratCuti } from "@/server/actions/suratCuti";
import { JENIS_CUTI_LABEL, STATUS_CUTI_LABEL } from "@/lib/cuti-utils";

function formatTanggalIndo(isoDate: string): string {
  const date = new Date(isoDate + (isoDate.includes("T") ? "" : "T00:00:00"));
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTanggalWaktuIndo(isoDate: string): string {
  const date = new Date(isoDate);
  return (
    date.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }) +
    ", " +
    date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }) +
    " WIB"
  );
}

function getNamaBulan(isoDate: string): string {
  const date = new Date(isoDate + "T00:00:00");
  return date.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
}

function formatJenisSurat(jenis: string): string {
  if (jenis === "lainnya") return "Cuti Khusus / Lainnya";
  return JENIS_CUTI_LABEL[jenis] ?? jenis;
}

const STATUS_PILL_STYLE: Record<string, string> = {
  diajukan: "border-blue-200 bg-blue-50 text-blue-700",
  disetujui: "border-emerald-200 bg-emerald-50 text-emerald-700",
  ditolak: "border-red-200 bg-red-50 text-red-700",
  dibatalkan: "border-amber-200 bg-amber-50 text-amber-700",
  draft: "border-slate-200 bg-slate-50 text-slate-600",
};

export function PreviewSuratCuti({ pengajuanCutiId }: { pengajuanCutiId: string }) {
  const [data, setData] = useState<DataSuratCuti | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    getDataSuratCuti(pengajuanCutiId)
      .then((res) => {
        if (res.ok && res.data) {
          setData(res.data);
        } else {
          setError(res.error ?? "Gagal memuat data.");
        }
      })
      .catch(() => setError("Gagal memuat data."))
      .finally(() => setLoading(false));
  }, [pengajuanCutiId]);

  if (loading) {
    return (
      <div className="space-y-4 rounded-xl bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-6 w-28" />
        </div>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return <p className="p-4 text-sm text-destructive">{error}</p>;
  }

  const isTwoSteps = data.approvalSteps.length >= 2;
  const step1 = data.approvalSteps[0] ?? null;
  const step2 = isTwoSteps ? data.approvalSteps[1] ?? null : null;
  const jenisLabel = formatJenisSurat(data.jenisCuti);

  return (
    <div className="mx-auto w-full max-w-[780px] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-md">
      {/* Top Accent Bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#8b1e24] via-[#b4232a] to-[#1e3a5f]" />

      <div className="space-y-6 p-6 sm:p-9">
        {/* Header / Kop Modern */}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start">
          <div className="flex items-center gap-3.5">
            <img
              src="/iai-logo.png"
              alt="IAI Wilayah DKI Jakarta"
              className="h-12 w-12 shrink-0 rounded-lg border border-slate-100 object-contain p-1"
            />
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-[#8b1e24] uppercase">
                Ikatan Akuntan Indonesia · Wilayah DKI Jakarta
              </p>
              <h2 className="mt-0.5 text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                Formulir Pengajuan Cuti
              </h2>
              <p className="text-xs text-slate-500">
                Jakarta, {formatTanggalIndo(data.tanggalPengajuan)}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                STATUS_PILL_STYLE[data.status] ?? STATUS_PILL_STYLE.draft
              }`}
            >
              {data.status === "disetujui" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {data.status === "ditolak" && <XCircle className="h-3.5 w-3.5" />}
              {data.status === "diajukan" && <Clock className="h-3.5 w-3.5" />}
              {STATUS_CUTI_LABEL[data.status] ?? data.status}
            </span>
            {data.approvalCode && (
              <span className="font-mono text-xs text-slate-500">
                No. Ref: <strong className="text-slate-700">{data.approvalCode}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Grid 2 Kolom: Pemohon & Tujuan */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Identitas Pemohon */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Data Pemohon
            </p>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Nama</dt>
                <dd className="text-right font-semibold text-slate-900">
                  {data.namaPemohon}
                </dd>
              </div>
              {data.jabatanPemohon && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Jabatan</dt>
                  <dd className="text-right font-medium text-slate-800">
                    {data.jabatanPemohon}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Divisi / Dept.</dt>
                <dd className="text-right font-medium text-slate-800">
                  {data.divisiPemohon}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Tahun Bergabung</dt>
                <dd className="text-right font-medium text-slate-800">
                  {data.tahunBergabung}
                </dd>
              </div>
            </dl>
          </div>

          {/* Tujuan Surat */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <p className="mb-2.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              Kepada Yth.
            </p>
            <p className="text-sm font-semibold text-slate-900">
              {data.namaApprover ?? "Pimpinan"}
            </p>
            <p className="text-xs text-slate-600">
              {data.jabatanApprover ?? "Direktur Eksekutif"}
            </p>
            <p className="mt-2 text-xs font-medium text-slate-700">
              Ikatan Akuntan Indonesia Wilayah DKI Jakarta
            </p>
            <p className="text-xs text-slate-500">Di Tempat</p>
          </div>
        </div>

        {/* Rincian Permohonan Cuti */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-slate-800">
            <CalendarDays className="h-4 w-4 text-[#8b1e24]" />
            <h3 className="text-xs font-semibold tracking-wider uppercase">
              Rincian Permohonan Cuti
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 pb-3.5 sm:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">Jenis Cuti</p>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {jenisLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Periode Cuti</p>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {formatTanggalIndo(data.tanggalMulai)}
                {data.tanggalMulai !== data.tanggalSelesai && (
                  <>
                    <br />
                    <span className="font-normal text-slate-500">s/d </span>
                    {formatTanggalIndo(data.tanggalSelesai)}
                  </>
                )}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Durasi</p>
              <p className="mt-0.5 inline-flex items-baseline gap-1 text-sm font-bold text-[#8b1e24]">
                <span className="text-lg">{data.jumlahHari}</span>
                <span>hari kerja</span>
              </p>
            </div>
          </div>

          <div className="pt-3.5">
            <p className="text-xs text-slate-500">Alasan / Keperluan</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
              {data.alasan}
            </p>
          </div>
        </div>

        {/* Rangkuman Saldo Cuti Tahunan */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Rangkuman Saldo Cuti Tahunan ({data.tahunCuti})
            </h3>
            <span className="text-xs text-slate-500">
              Periode {getNamaBulan(data.tanggalMulai)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-center">
              <p className="text-[11px] text-slate-500">Kuota Awal</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {data.kuotaAwal} <span className="text-xs font-normal text-slate-500">hr</span>
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-center">
              <p className="text-[11px] text-slate-500">Cuti Bersama</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {data.cutiBersamaTerpakai}{" "}
                <span className="text-xs font-normal text-slate-500">hr</span>
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-center">
              <p className="text-[11px] text-slate-500">Sudah Diambil</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {data.cutiSudahDiambil}{" "}
                <span className="text-xs font-normal text-slate-500">hr</span>
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-center">
              <p className="text-[11px] text-blue-700">Potong Tahunan</p>
              <p className="mt-1 text-base font-bold text-blue-800">
                {data.potonganSaldoTahunan}{" "}
                <span className="text-xs font-normal text-blue-600">hr</span>
              </p>
            </div>
            <div className="col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-center sm:col-span-1">
              <p className="text-[11px] font-medium text-emerald-700">Sisa Cuti</p>
              <p className="mt-1 text-base font-bold text-emerald-800">
                {data.sisaCuti}{" "}
                <span className="text-xs font-normal text-emerald-700">hr</span>
              </p>
            </div>
          </div>
        </div>

        {/* Blok Persetujuan & Tanda Tangan Digital */}
        <div className="space-y-2.5 pt-1">
          <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
            Pengesahan & Persetujuan
          </h3>

          <div
            className={`grid grid-cols-1 gap-3 ${
              isTwoSteps ? "sm:grid-cols-3" : "sm:grid-cols-2"
            }`}
          >
            {/* Kartu Pemohon */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-4">
              <div>
                <p className="text-xs font-semibold text-slate-700">Diajukan oleh</p>
                <p className="text-[11px] text-slate-500">Pemohon</p>
              </div>
              <div className="my-4 flex items-center gap-1.5 text-xs text-slate-600">
                <UserCheck className="h-4 w-4 text-slate-400" />
                <span>Diajukan via ARKA</span>
              </div>
              <div className="border-t border-slate-200 pt-2.5">
                <p className="text-sm font-semibold text-slate-900">
                  {data.namaPemohon}
                </p>
                <p className="text-[11px] text-slate-500">
                  {data.jabatanPemohon ?? data.divisiPemohon}
                </p>
              </div>
            </div>

            {/* Kartu Tahap 1 — Mengetahui (jika 2 tahap) */}
            {isTwoSteps && step1 && (
              <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                <div>
                  <p className="text-xs font-semibold text-slate-700">Mengetahui</p>
                  <p className="text-[11px] text-slate-500">{step1.stepLabel}</p>
                </div>
                <div className="my-4">
                  {step1.status === "disetujui" && step1.actedAt ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
                      <div className="flex items-center gap-1 font-semibold">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Disetujui Digital
                      </div>
                      <p className="mt-0.5 text-[10px] text-emerald-700">
                        {formatTanggalWaktuIndo(step1.actedAt)}
                      </p>
                    </div>
                  ) : step1.status === "ditolak" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                      <XCircle className="h-3.5 w-3.5" />
                      Ditolak
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700">
                      <Clock className="h-3.5 w-3.5" />
                      Menunggu persetujuan
                    </span>
                  )}
                </div>
                <div className="border-t border-slate-200 pt-2.5">
                  <p className="text-sm font-semibold text-slate-900">
                    {step1.approverNama}
                  </p>
                  {step1.approverJabatan && (
                    <p className="text-[11px] text-slate-500">
                      {step1.approverJabatan}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Kartu Menyetujui (Final Approver) */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-4">
              <div>
                <p className="text-xs font-semibold text-slate-700">Menyetujui</p>
                <p className="text-[11px] text-slate-500">
                  {isTwoSteps && step2
                    ? step2.stepLabel
                    : step1?.stepLabel ?? "Approver"}
                </p>
              </div>
              <div className="my-4">
                {data.status === "disetujui" && data.approvedAt ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
                    <div className="flex items-center gap-1 font-semibold">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Disetujui Digital via ARKA
                    </div>
                    <p className="mt-0.5 text-[10px] text-emerald-700">
                      {formatTanggalWaktuIndo(data.approvedAt)}
                      {data.approvalCode ? ` · ${data.approvalCode}` : ""}
                    </p>
                  </div>
                ) : data.status === "ditolak" ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                    <XCircle className="h-3.5 w-3.5" />
                    Ditolak
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700">
                    <Clock className="h-3.5 w-3.5" />
                    Menunggu persetujuan
                  </span>
                )}
              </div>
              <div className="border-t border-slate-200 pt-2.5">
                <p className="text-sm font-semibold text-slate-900">
                  {data.namaApprover ?? "Belum ditetapkan"}
                </p>
                {data.jabatanApprover && (
                  <p className="text-[11px] text-slate-500">
                    {data.jabatanApprover}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {["draft", "diajukan", "disetujui"].includes(data.status) && (
          <div className="flex justify-center py-2">
            <ArkaDigitalSeal status={data.status === "disetujui" ? "final" : isTwoSteps && step1?.status === "disetujui" ? "stage1" : "pending"} />
          </div>
        )}

        {/* Footer Catatan */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs text-slate-600 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>
                Kontak selama cuti:{" "}
                <strong className="text-slate-800">{data.noHpPemohon}</strong>
              </span>
            </div>
            {data.namaDelegasi && (
              <div className="flex items-start gap-1.5">
                <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>
                  PIC Pengganti:{" "}
                  <strong className="text-slate-800">
                    {data.namaDelegasi}
                    {data.jabatanDelegasi ? ` (${data.jabatanDelegasi})` : ""}
                  </strong>
                  {data.delegasiCatatan ? ` — ${data.delegasiCatatan}` : ""}
                </span>
              </div>
            )}
          </div>
          <p className="shrink-0 text-[11px] text-slate-400 sm:text-right">
            Dokumen elektronik resmi · ARKA
          </p>
        </div>
      </div>
    </div>
  );
}
