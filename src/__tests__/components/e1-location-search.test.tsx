import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocationSearch } from "@/components/absensi/manage/LocationSearch";
import { tryParseCoordinatesOrGoogleMapsUrl } from "@/lib/location-coords";

afterEach(() => vi.unstubAllGlobals());

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("parser koordinat", () => {
  it("membaca koordinat dan link panjang, menolak di luar rentang", () => {
    const point = { lat: -6.2262, lng: 106.8583 };
    for (const text of [
      "-6.2262, 106.8583",
      "https://www.google.com/maps/@-6.2262,106.8583,17z",
      "https://www.google.com/maps/place/X/@-6.1,106.1/data=!3d-6.2262!4d106.8583",
    ]) {
      expect(tryParseCoordinatesOrGoogleMapsUrl(text)).toEqual(point);
    }
    expect(tryParseCoordinatesOrGoogleMapsUrl("-96.5, 106.8")).toBeNull();
    expect(
      tryParseCoordinatesOrGoogleMapsUrl("https://maps.app.goo.gl/abc"),
    ).toBeNull();
  });
});

describe("input lokasi", () => {
  it("menerapkan koordinat dan link panjang tanpa memanggil provider", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const onSelect = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<LocationSearch onSelect={onSelect} />));
    const input = container.querySelector("input")!;
    const apply = container.querySelector("button")!;

    await type(input, "-6.2262, 106.8583");
    await click(apply);
    expect(onSelect).toHaveBeenLastCalledWith(-6.2262, 106.8583);
    await type(input, "https://maps.app.goo.gl/abc");
    await click(apply);
    await type(input, "Gedung Uji");
    await click(apply);
    expect(onSelect).toHaveBeenCalledTimes(1);

    await type(input, "https://www.google.com/maps/@-6.2,106.8,17z");
    await click(apply);
    expect(onSelect).toHaveBeenLastCalledWith(-6.2, 106.8);
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => root.unmount());
  });
});
