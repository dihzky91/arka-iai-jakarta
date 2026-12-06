"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Plus, Tag } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  createLabel,
  listLabels,
  updateProjectLabels,
  type ProjectLabelRow,
} from "@/server/actions/projects";

const QUICK_COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"];

export function ProjectLabelPicker({
  projectId,
  selectedLabels,
  canManage,
  onLabelsUpdated,
}: {
  projectId: string;
  selectedLabels: ProjectLabelRow[];
  canManage: boolean;
  onLabelsUpdated: (next: ProjectLabelRow[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [allLabels, setAllLabels] = useState<ProjectLabelRow[] | null>(null);
  const [loadingLabels, setLoadingLabels] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(QUICK_COLORS[0]!);
  const [isPending, startTransition] = useTransition();

  const selectedIds = new Set(selectedLabels.map((l) => l.id));

  async function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen && allLabels === null) {
      setLoadingLabels(true);
      try {
        const rows = await listLabels();
        setAllLabels(rows);
      } catch {
        toast.error("Gagal memuat daftar label.");
      } finally {
        setLoadingLabels(false);
      }
    }
  }

  function toggleLabel(label: ProjectLabelRow) {
    const nextIds = selectedIds.has(label.id)
      ? selectedLabels.filter((l) => l.id !== label.id).map((l) => l.id)
      : [...selectedLabels.map((l) => l.id), label.id];

    const optimistic = selectedIds.has(label.id)
      ? selectedLabels.filter((l) => l.id !== label.id)
      : [...selectedLabels, label];
    onLabelsUpdated(optimistic);

    startTransition(async () => {
      const result = await updateProjectLabels(projectId, nextIds);
      if (result.ok) {
        onLabelsUpdated(result.data);
      } else {
        onLabelsUpdated(selectedLabels);
        toast.error(result.error);
      }
    });
  }

  function handleQuickCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    startTransition(async () => {
      const created = await createLabel(trimmed, newColor, null);
      if (!created.ok) {
        toast.error("Gagal membuat label baru.");
        return;
      }
      const refreshed = await listLabels();
      setAllLabels(refreshed);
      setNewName("");
      const createdRow = refreshed.find(
        (l) => l.name.toLowerCase() === trimmed.toLowerCase(),
      );
      if (createdRow) {
        const nextIds = Array.from(new Set([...selectedLabels.map((l) => l.id), createdRow.id]));
        const assigned = await updateProjectLabels(projectId, nextIds);
        if (assigned.ok) {
          onLabelsUpdated(assigned.data);
          toast.success(`Label "${createdRow.name}" ditambahkan.`);
        }
      }
    });
  }

  return (
    <>
      {selectedLabels.map((label) => (
        <Badge
          key={label.id}
          variant="outline"
          style={{ borderColor: label.color, color: label.color }}
        >
          {label.name}
        </Badge>
      ))}

      {canManage ? (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex h-5 items-center gap-1 rounded-full border border-dashed border-border/80 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/60 hover:text-primary"
              title="Kelola label project"
            >
              <Tag className="h-3 w-3" />
              {selectedLabels.length === 0 ? "Label" : "+"}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Label Project
            </p>

            {loadingLabels ? (
              <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                Memuat label...
              </div>
            ) : allLabels && allLabels.length > 0 ? (
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {allLabels.map((label) => {
                  const active = selectedIds.has(label.id);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      disabled={isPending}
                      onClick={() => toggleLabel(label)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: label.color }}
                        />
                        <span className="truncate font-medium text-foreground">
                          {label.name}
                        </span>
                      </span>
                      {active ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" /> : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="py-2 text-xs text-muted-foreground">Belum ada label.</p>
            )}

            <form
              onSubmit={handleQuickCreate}
              className="mt-2.5 space-y-2 border-t border-border/60 pt-2.5"
            >
              <div className="flex items-center gap-1.5">
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Buat label baru..."
                  className="h-7 text-xs"
                  disabled={isPending}
                />
                <Button
                  type="submit"
                  size="icon-sm"
                  className="h-7 w-7 shrink-0"
                  disabled={isPending || !newName.trim()}
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                {QUICK_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setNewColor(color)}
                    className={`h-4 w-4 rounded-full transition-transform ${
                      newColor === color ? "scale-110 ring-2 ring-primary ring-offset-1" : ""
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Pilih warna ${color}`}
                  />
                ))}
              </div>
            </form>
          </PopoverContent>
        </Popover>
      ) : null}
    </>
  );
}
