import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AssessmentRecap } from "@/components/penilaian/AssessmentRecap";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/performance", () => ({}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rows = Parameters<typeof AssessmentRecap>[0]["rows"];
const row = (id: string, status: Rows[number]["status"], nilai: number | null): Rows[number] => ({
  id, nama: `Pegawai ${id}`, jabatan: null, status, revision: 1, totalTugas: "88.50", totalPerilaku: "93.00", catatan: null, alasanKembali: null,
  items: [{ id: 1, bagian: "tugas", urutan: 1, uraian: "Kriteria", bobotBp: 10000, nilai, catatan: null }],
  nilaiAwal: { 1: 75 },
});

let root: Root;
let container: HTMLDivElement;
function render(rows: Rows, peran: Parameters<typeof AssessmentRecap>[0]["peran"]) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<AssessmentRecap rows={rows} peran={peran} />));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const button = (label: string) => [...container.querySelectorAll("button")].find((element) => element.textContent?.includes(label));

it("menandai nilai rendah dan perubahan tanpa membuka rincian", () => {
  render([row("A", "submitted", 60)], "reviewer");
  expect(container.textContent).toContain("Tugas 88,5 · Perilaku 93");
  expect(container.textContent).toContain("1 nilai di bawah 70 · 1 nilai diubah");
  expect(container.querySelector("input")).toBeNull();
});

it("penilai hanya mengajukan yang lengkap", () => {
  render([row("A", "draft", 80), row("B", "draft", null)], "penilai");
  expect(button("Ajukan semua yang lengkap (1)")).toBeDefined();
});

it("Setujui semua memperingatkan penilaian bertanda yang belum dibuka, lalu diam setelah dibuka", () => {
  render([row("A", "submitted", 60), { ...row("B", "submitted", 75), nilaiAwal: { 1: 75 } }], "reviewer");
  const dialog = () => document.querySelector('[role="alertdialog"]')?.textContent ?? "";
  act(() => button("Setujui semua (2)")!.click());
  expect(dialog()).toContain("1 penilaian bertanda belum dibuka");
  expect(dialog()).toContain("Pegawai A (1 nilai di bawah 70, 1 nilai diubah)");
  expect(dialog()).not.toContain("Pegawai B (");
  act(() => [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((element) => element.textContent === "Batal")!.click());
  act(() => container.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  act(() => button("Setujui semua (2)")!.click());
  expect(dialog()).toContain("Pegawai A, Pegawai B");
  expect(dialog()).not.toContain("Perhatian");
});

it("pemantau tidak punya aksi", () => {
  render([row("A", "reviewed", 80)], "pemantau");
  expect(button("Sahkan")).toBeUndefined();
  expect(button("Setujui")).toBeUndefined();
});

it("isian yang belum disimpan bertahan saat ditutup dan menahan persetujuan", () => {
  render([row("A", "submitted", 80)], "reviewer");
  const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  act(() => toggle.click());
  const input = container.querySelector<HTMLInputElement>('[aria-label="Nilai tugas 1"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "90");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => toggle.click());
  expect(container.textContent).toContain("Belum disimpan");
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Setujui Pegawai A"]')!.disabled).toBe(true);
  act(() => toggle.click());
  expect(container.querySelector<HTMLInputElement>('[aria-label="Nilai tugas 1"]')!.value).toBe("90");
});
