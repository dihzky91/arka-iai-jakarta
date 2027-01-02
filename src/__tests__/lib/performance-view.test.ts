import { expect, it } from "vitest";
import { initialScores } from "@/lib/performance/view";

const submitted = (nilai: number) => ({ aksi: "submitted", detail: { items: [{ id: 1, nilai }] } });

it("nilai awal tetap dari pengajuan pertama setelah dikembalikan dan diajukan ulang", () => {
  const events = [{ aksi: "created", detail: null }, submitted(75), { aksi: "returned", detail: null }, submitted(85)];
  expect(initialScores(events)).toEqual({ 1: 75 });
});

it("kosong sebelum ada pengajuan", () => {
  expect(initialScores([{ aksi: "created", detail: null }])).toEqual({});
});
