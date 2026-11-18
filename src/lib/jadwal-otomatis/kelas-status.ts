export type DerivedKelasStatus =
  | "draft"
  | "scheduled"
  | "ongoing"
  | "completed"
  | "cancelled";

export type KelasStatusInput = {
  status: string;
  totalSessions: number;
  startDate: string;
  endDate: string | null;
};

export function deriveKelasStatus(
  row: KelasStatusInput,
  today: string,
): DerivedKelasStatus {
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "completed") return "completed";
  if (row.totalSessions === 0) return "draft";
  if (row.endDate && row.endDate < today) return "completed";
  if (row.startDate <= today && (!row.endDate || today <= row.endDate)) {
    return "ongoing";
  }
  return "scheduled";
}
