import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePerformanceAction } from "@/components/penilaian/use-performance-action";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let run: ReturnType<typeof usePerformanceAction>["run"];

function Probe() {
  run = usePerformanceAction().run;
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
});
afterEach(() => act(() => root.unmount()));

const ok = async () => ({ ok: true as const, data: { id: 7 } });

it("pindah halaman tanpa refresh bila ada URL tujuan", async () => {
  await act(async () => run(ok, "Dibuat.", ({ id }) => `/penilaian/${id}`));
  expect(router.push).toHaveBeenCalledExactlyOnceWith("/penilaian/7");
  expect(router.refresh).not.toHaveBeenCalled();
});

it("memuat ulang data bila tetap di halaman yang sama", async () => {
  await act(async () => run(ok, "Tersimpan.", () => {}));
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(router.push).not.toHaveBeenCalled();
});

it("tidak berpindah maupun memuat ulang bila aksi ditolak", async () => {
  await act(async () => run(async () => ({ ok: false as const, error: "Ditolak" }), "Dibuat.", () => "/penilaian"));
  expect(router.push).not.toHaveBeenCalled();
  expect(router.refresh).not.toHaveBeenCalled();
});
