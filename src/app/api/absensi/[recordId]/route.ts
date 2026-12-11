import { getAttendanceLocationDetail } from "@/server/actions/absensi";
import { attendanceError, attendanceJson } from "../response";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ recordId: string }> },
) {
  try {
    const { recordId } = await params;
    return attendanceJson(await getAttendanceLocationDetail(recordId));
  } catch (error) {
    return attendanceError(error, "Gagal mengambil detail lokasi absensi.");
  }
}
