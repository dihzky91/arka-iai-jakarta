export type HonorariumClassReference = {
  kelasId: string;
  programName: string;
  namaKelas: string;
  angkatan: number | null;
  classTypeName: string;
};

function normalize(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");
}

export function formatHonorariumClassReference(row: HonorariumClassReference) {
  const name = row.namaKelas.trim();
  const parts = [name || row.programName];
  if (name && !normalize(name).includes(normalize(row.programName))) {
    parts.unshift(row.programName);
  }
  if (row.angkatan !== null && !new RegExp(`\\b(angkatan|akt\\.?)\\s*[-:]?\\s*${row.angkatan}\\b`, "i").test(name)) {
    parts.push(`Angkatan ${row.angkatan}`);
  }
  if (row.classTypeName && !normalize(name).includes(normalize(row.classTypeName))) {
    parts.push(row.classTypeName);
  }
  return parts.join(" · ");
}

export function groupHonorariumClassReferences<T extends HonorariumClassReference>(
  rows: readonly T[],
  key: (row: T) => string,
): Map<string, string[]> {
  const groups = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const groupKey = key(row);
    const group = groups.get(groupKey) ?? new Map<string, string>();
    group.set(row.kelasId, formatHonorariumClassReference(row));
    groups.set(groupKey, group);
  }
  return new Map(Array.from(groups, ([id, group]) => [
    id,
    Array.from(group.values()).sort((a, b) => a.localeCompare(b, "id-ID")),
  ]));
}
