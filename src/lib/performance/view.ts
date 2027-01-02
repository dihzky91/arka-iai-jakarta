export const formatWaktu = (value: Date | string | null) =>
  value
    ? `${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(value))} WIB`
    : null;

/** Nilai pada pengajuan pertama penilai (events urut lama ke baru), agar nilai asli tetap terlihat setelah diajukan ulang. */
export function initialScores(events: readonly { aksi: string; detail: unknown }[]): Record<number, number | null> {
  const submitted = events.find((event) => event.aksi === "submitted");
  const items = (submitted?.detail as { items?: { id: number; nilai: number | null }[] } | null | undefined)?.items ?? [];
  return Object.fromEntries(items.map((item) => [item.id, item.nilai]));
}

export function signatures(data: {
  evaluatorNama: string | null; submittedAt: Date | null;
  reviewerNama: string | null; reviewedAt: Date | null;
  acknowledgerNama: string | null; acknowledgedAt: Date | null;
}) {
  return [
    { peran: "Penilai", nama: data.evaluatorNama, waktu: formatWaktu(data.submittedAt) },
    { peran: "Reviewer", nama: data.reviewerNama, waktu: formatWaktu(data.reviewedAt) },
    { peran: "Mengetahui", nama: data.acknowledgerNama, waktu: formatWaktu(data.acknowledgedAt) },
  ];
}
