import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttendanceLocationDetail } from "@/components/absensi/AttendanceLocationDetail";

afterEach(() => vi.unstubAllGlobals());

describe("A2 single-record location dialog", () => {
  it("fetches on demand, shows only the selected record, and forgets detail on close", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          tanggal: "2026-12-10", latMasuk: 12.345, lngMasuk: 23.456, jarakMasukMeter: 0,
          latPulang: null, lngPulang: null, jarakPulangMeter: null, catatan: "Catatan sintetis",
        },
      }),
    });
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<AttendanceLocationDetail recordId="fixture/record" date="2026-12-10" />);
      });
      const trigger = container.querySelector("button")!;
      expect(trigger).toHaveTextContent("Detail lokasi");
      expect(fetch).not.toHaveBeenCalled();
      await act(async () => trigger.click());
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog).toHaveTextContent("Detail Lokasi Absensi");
      expect(dialog).toHaveTextContent("Catatan sintetis");
      expect(dialog).toHaveTextContent("0 m dari lokasi absensi");
      expect(dialog).toHaveTextContent("Koordinat tidak tercatat");
      expect(fetch).toHaveBeenCalledWith("/api/absensi/fixture%2Frecord", expect.objectContaining({
        cache: "no-store",
      }));
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(document.body).not.toHaveTextContent("Catatan sintetis");

      fetch.mockResolvedValue({ ok: false, status: 404 });
      await act(async () => trigger.click());
      expect(document.querySelector('[role="alert"]')).toHaveTextContent("Detail lokasi tidak dapat dimuat.");
      expect(document.body).not.toHaveTextContent("Catatan sintetis");
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
