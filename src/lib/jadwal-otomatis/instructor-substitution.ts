export type SessionSlot = {
  scheduledDate: string;
  timeSlotStart: string;
  timeSlotEnd: string;
};

export function instructorSlotsOverlap(a: SessionSlot, b: SessionSlot): boolean {
  return a.scheduledDate === b.scheduledDate &&
    a.timeSlotStart < b.timeSlotEnd && b.timeSlotStart < a.timeSlotEnd;
}

export function canSubstituteSession(session: {
  status: string;
  isExamDay: boolean;
  materiName: string | null;
}): boolean {
  return !session.isExamDay && Boolean(session.materiName) &&
    ["scheduled", "makeup"].includes(session.status);
}

export function replacementInstructorId(plannedInstructorId: string, newInstructorId: string): string | null {
  return newInstructorId === plannedInstructorId ? null : newInstructorId;
}
