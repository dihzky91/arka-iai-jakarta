import { listAbsensiKaryawan } from "@/server/actions/absensi";
import { attendanceError, attendanceJson } from "./response";

function readPositiveInt(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await listAbsensiKaryawan({
      userId: searchParams.get("userId") ?? undefined,
      tanggalMulai: searchParams.get("tanggalMulai") ?? undefined,
      tanggalSelesai: searchParams.get("tanggalSelesai") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      page: readPositiveInt(searchParams.get("page")),
      pageSize: readPositiveInt(searchParams.get("pageSize")),
    });

    return attendanceJson(result);
  } catch (error) {
    return attendanceError(error, "Gagal mengambil absensi.");
  }
}
