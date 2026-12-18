/** Widget yang boleh berbagi baris pada layar `lg`; sisanya selebar penuh. */
const HALF_WIDTH = new Set([
  "today_agenda",
  "upcoming_events",
  "my_tasks",
  "projects_overview",
  "tasks_overview",
  "antrean_persuratan",
]);

export interface WidgetBlock {
  keys: string[];
  span: "full" | "half";
}

/**
 * Auto-packing tanpa mengubah urutan: kartu metrik berurutan digabung satu baris,
 * widget setengah lebar tanpa pasangan dilebarkan agar tidak ada kolom kosong.
 */
export function packWidgetBlocks(keys: string[]): WidgetBlock[] {
  const blocks: WidgetBlock[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    if (key.startsWith("metric_")) {
      const group = [key];
      while (keys[i + 1]?.startsWith("metric_")) group.push(keys[++i]!);
      blocks.push({ keys: group, span: "full" });
    } else if (HALF_WIDTH.has(key) && HALF_WIDTH.has(keys[i + 1] ?? "")) {
      blocks.push({ keys: [key], span: "half" }, { keys: [keys[++i]!], span: "half" });
    } else {
      blocks.push({ keys: [key], span: "full" });
    }
  }
  return blocks;
}
