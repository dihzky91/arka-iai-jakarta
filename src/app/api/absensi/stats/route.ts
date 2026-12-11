import { getAbsensiStats } from "@/server/actions/absensi";
import { attendanceError, attendanceJson } from "../response";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await getAbsensiStats({
      userId: searchParams.get("userId") ?? undefined,
      tanggalMulai: searchParams.get("tanggalMulai") ?? undefined,
      tanggalSelesai: searchParams.get("tanggalSelesai") ?? undefined,
    });

    return attendanceJson(result);
  } catch (error) {
    return attendanceError(error, "Gagal mengambil statistik absensi.");
  }
}
