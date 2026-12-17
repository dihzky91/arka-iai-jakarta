export function isCoursePauseProgram(code: string, name: string): boolean {
  return /^(BREVET_AB|BREVET_C|AB|C|BFA)$/i.test(code.trim()) ||
    /^(brevet\s*(ab|c)|bfa)$/i.test(name.trim());
}

export function intersectsCoursePause(
  course: { status: string; startDate: string; endDate: string | null },
  start: string,
  end: string,
): boolean {
  return course.status === "active" && course.startDate <= end &&
    (course.endDate === null || course.endDate >= start);
}
