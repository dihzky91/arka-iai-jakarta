export type ExamDateInfo = {
  kelasId: string;
  tanggalUjian: string;
};

/**
 * Menandai kelas yang masih punya jadwal ujian pada hari ini atau setelahnya.
 * Kelas tanpa ujian tidak masuk map (dianggap belum pernah dijadwalkan).
 */
export function buildHasFutureExamMap(
  exams: ExamDateInfo[],
  today: string,
): Map<string, boolean> {
  const map = new Map<string, boolean>();
  for (const exam of exams) {
    if (exam.tanggalUjian >= today) {
      map.set(exam.kelasId, true);
    } else if (!map.has(exam.kelasId)) {
      map.set(exam.kelasId, false);
    }
  }
  return map;
}

/**
 * Kelas dianggap sudah lewat jika sudah punya ujian tetapi tidak ada satu pun
 * ujian pada hari ini/ke depan.
 */
export function isKelasLewat(
  jumlahUjian: number,
  hasFutureExam: boolean,
): boolean {
  return jumlahUjian > 0 && !hasFutureExam;
}
