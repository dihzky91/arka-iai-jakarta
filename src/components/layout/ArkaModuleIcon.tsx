export const moduleIconPaths: Record<string, string[]> = {
  "Utama": [
    "M3 3h8v8H3ZM14 3h7v8h-7ZM3 14h8v7H3ZM14 14h7v7h-7Z"
  ],
  "Projects": [
    "M3 5h7l2 3h9v13H3Z",
    "M7 17v-4m5 4v-6m5 6v-3"
  ],
  "Kepegawaian": [
    "M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM5 21v-3a7 7 0 0 1 14 0v3Z",
    "M3 7v5m18-5v5"
  ],
  "Persuratan": [
    "M3 5h18v14H3Z",
    "m3 6 9 7 9-7M7 16h5"
  ],
  "Sertifikat & Kegiatan": [
    "M12 2l3 2 4 1 1 4 2 3-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-3 1-4 4-1Z",
    "m8 12 3 3 5-6"
  ],
  "Program & Ujian": [
    "M4 5h16v16H4Z",
    "M8 2v6m8-6v6M4 10h16m-12 4h2m4 0h2m-8 3h2m4 0h2"
  ],
  "Rekrutmen": [
    "M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM2 21v-3a7 7 0 0 1 14 0v3Z",
    "m16 11 2 2 4-5"
  ],
  "PPL & Evaluasi": [
    "M3 3h18v13H3Z",
    "M12 16v5m-5 0h10M6 12l4-4 4 2 4-4"
  ],
  "Keuangan": [
    "M3 8l9-5 9 5Z",
    "M5 11v7m5-7v7m4-7v7m5-7v7M3 21h18"
  ],
  "Administrasi": [
    "M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1Z",
    "M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8Z"
  ]
};

export function ArkaModuleIcon({ title, className }: { title: string; className?: string }) {
  const paths = moduleIconPaths[title];
  if (!paths) return null;
  return <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{paths.map((d, i) => <path key={i} d={d} fill={i === 0 ? "currentColor" : "none"} fillOpacity={0.16} />)}</svg>;
}

