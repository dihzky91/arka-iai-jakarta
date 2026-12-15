import {
  createAttendanceShift,
  createAttendanceShiftVersion,
  listAttendanceShifts,
  type AttendanceShiftWithVersions,
} from "@/server/actions/attendance-management";
import { validateShiftDefinition } from "@/lib/absensi-utils";
import {
  findMatchingVersionId,
  managedShiftCode,
  type ShiftTiming,
} from "@/lib/attendance-schedule-form";

/**
 * Kembalikan versi shift untuk jam yang diminta. Bila belum ada, buat versi
 * baru pada shift kelolaan; versi lama tidak diubah.
 */
export async function resolveShiftVersionId(
  timing: ShiftTiming,
  owner: { key: string; name: string },
  knownShifts?: AttendanceShiftWithVersions[],
): Promise<{ ok: true; versionId: string } | { ok: false; error: string }> {
  const check = validateShiftDefinition(timing);
  if (!check.ok) return check;

  const code = managedShiftCode(owner.key);
  if (knownShifts) {
    const cached = findMatchingVersionId(knownShifts, timing, code);
    if (cached) return { ok: true, versionId: cached };
  }

  const shifts = await listAttendanceShifts();
  const existing = findMatchingVersionId(shifts, timing, code);
  if (existing) return { ok: true, versionId: existing };

  const own = shifts.find((shift) => shift.code === code);
  if (own && !own.archivedAt) {
    const result = await createAttendanceShiftVersion({
      shiftId: own.id,
      ...timing,
    });
    return result.ok ? { ok: true, versionId: result.versionId } : result;
  }
  const result = await createAttendanceShift({
    // Shift kelolaan yang pernah diarsipkan tetap menyimpan kodenya.
    code: own ? managedShiftCode(`${Date.now()}_${owner.key}`) : code,
    name: owner.name.slice(0, 150),
    ...timing,
  });
  return result.ok ? { ok: true, versionId: result.versionId } : result;
}
