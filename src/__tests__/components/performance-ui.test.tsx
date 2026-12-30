import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssessmentForm, type AssessmentFormProps } from "@/components/penilaian/AssessmentForm";
import { getVisibleNavigationSections } from "@/components/layout/navigation";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/server/actions/performance", () => ({}));

const props: AssessmentFormProps = {
  id: "sintetis", revision: 1, status: "draft", peran: "penilai", catatan: null, nilaiAwal: {},
  items: [
    { id: 1, bagian: "tugas", urutan: 1, uraian: "Kriteria A", bobotBp: 10000, nilai: null, catatan: null },
    { id: 2, bagian: "perilaku", urutan: 1, uraian: "Perilaku A", bobotBp: 10000, nilai: 70, catatan: null },
  ],
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

function render(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const field = () => container.querySelector<HTMLInputElement>('[aria-label="Nilai tugas 1"]')!;
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((element) => element.textContent?.trim() === label);
const total = () => container.querySelector('[data-testid="total-tugas"]')!.textContent;

function type(value: string) {
  // Setter asli agar React menerima perubahan input terkontrol.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("form penilaian", () => {
  it("menghitung total langsung dan menahan pengajuan sebelum disimpan", () => {
    render(<AssessmentForm {...props} />);
    expect(total()).toBe("-");
    type("80");
    expect(total()).toBe("80.00");
    expect(button("Simpan")!.disabled).toBe(false);
    expect(button("Ajukan ke reviewer")!.disabled).toBe(true);
  });

  it("menolak nilai di luar 0–100", () => {
    render(<AssessmentForm {...props} />);
    type("101");
    expect(button("Simpan")!.disabled).toBe(true);
  });

  it("hanya baca bagi yang bukan gilirannya", () => {
    render(<AssessmentForm {...props} peran="reviewer" />);
    expect(field().disabled).toBe(true);
    expect(button("Simpan")).toBeUndefined();
  });
});

describe("menu Penilaian Kinerja", () => {
  const visible = (performanceAccess: boolean, isSuperAdmin: boolean) =>
    getVisibleNavigationSections({ userCapabilities: [], isSuperAdmin, performanceAccess })
      .flatMap((section) => section.items)
      .some((item) => item.href === "/penilaian");

  it("mengikuti penugasan, bukan status super admin", () => {
    expect(visible(false, true)).toBe(false);
    expect(visible(true, false)).toBe(true);
  });
});
