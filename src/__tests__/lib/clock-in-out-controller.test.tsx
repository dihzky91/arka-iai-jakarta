import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clockIn,
  clockOut,
  getTodayClockStatus,
  type TodayClockStatus,
} from "@/server/actions/absensi-clock";
import { ClockInOutCard } from "@/components/absensi/ClockInOutCard";
import { useClockInOutController } from "@/components/absensi/useClockInOutController";

vi.mock("@/server/actions/absensi-clock", () => ({
  clockIn: vi.fn(),
  clockOut: vi.fn(),
  clockInPenugasan: vi.fn(),
  clockOutPenugasan: vi.fn(),
  recordTrip: vi.fn(),
  getTodayClockStatus: vi.fn(),
}));

const initial: TodayClockStatus = {
  tanggal: "2026-12-18",
  shift: { isWeekend: false, label: "Pagi", jamMasuk: "09:00", jamPulang: "18:00" },
  config: {
    id: 1,
    namaLokasi: "Kantor Uji",
    officeLat: 0,
    officeLng: 0,
    radiusMeter: 150,
    wajibGpsWfo: false,
    weekdayJamMasuk: "09:00",
    weekdayJamPulang: "18:00",
    weekendJamMasuk: "09:00",
    weekendJamPulang: "18:00",
    toleransiTerlambatMenit: 0,
    locations: [],
  },
  record: null,
};

const working: TodayClockStatus = {
  ...initial,
  record: {
    id: "record-test",
    jamMasuk: "2026-12-18T02:00:00Z",
    jamPulang: null,
    status: "hadir",
    modeKerja: "wfo",
    keterlambatanMenit: 0,
  },
};

describe("CP-02A clock controller and existing card", () => {
  let online: boolean;
  let visibility: DocumentVisibilityState;
  let container: HTMLDivElement;
  let root: Root;

  function renderController(status = initial) {
    const result = {} as { current: ReturnType<typeof useClockInOutController> };
    function Harness({ status }: { status: TodayClockStatus }) {
      result.current = useClockInOutController(status);
      return null;
    }
    const rerender = (next: TodayClockStatus) => {
      act(() => root.render(<Harness status={next} />));
    };
    rerender(status);
    return { result, rerender };
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T16:59:58Z"));
    online = true;
    visibility = "visible";
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    vi.mocked(getTodayClockStatus).mockReset().mockResolvedValue(working);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("updates the existing card when the server prop changes, including to null", () => {
    act(() => root.render(<ClockInOutCard initialStatus={initial} compact />));
    expect(container).toHaveTextContent("Belum Clock In");
    act(() => root.render(<ClockInOutCard initialStatus={working} compact />));
    expect(container).toHaveTextContent("Sedang Bekerja");
    act(() => root.render(<ClockInOutCard initialStatus={null} compact />));
    expect(container).toBeEmptyDOMElement();
  });

  it("deduplicates resume events and applies a 60-second cooldown", async () => {
    let resolveStatus!: (value: TodayClockStatus) => void;
    vi.mocked(getTodayClockStatus).mockReturnValueOnce(
      new Promise((resolve) => { resolveStatus = resolve; }),
    );
    const { result } = renderController();
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {});
    expect(getTodayClockStatus).not.toHaveBeenCalled();

    visibility = "visible";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pageshow"));
    });
    await act(async () => { resolveStatus(working); });
    expect(result.current.status).toBe(working);
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(getTodayClockStatus).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date("2026-12-18T17:00:58Z"));
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(getTodayClockStatus).toHaveBeenCalledTimes(2);
    act(() => root.render(null));
    window.dispatchEvent(new Event("pageshow"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refreshes once on Jakarta midnight and accepts the previous work date for an open shift", async () => {
    const { result } = renderController();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(getTodayClockStatus).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(result.current.status).toBe(working);
    await act(async () => { await vi.advanceTimersByTimeAsync(65_000); });
    expect(getTodayClockStatus).toHaveBeenCalledTimes(1);
  });

  it("keeps a newer prop when a previous status read resolves late", async () => {
    let resolveStatus!: (value: TodayClockStatus) => void;
    vi.mocked(getTodayClockStatus).mockReturnValueOnce(
      new Promise((resolve) => { resolveStatus = resolve; }),
    );
    const { result, rerender } = renderController();
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    rerender(working);
    await act(async () => { resolveStatus(initial); });
    expect(result.current.status).toBe(working);
  });

  it("blocks calls while offline and when the network drops during GPS lookup", async () => {
    let finishGps!: PositionCallback;
    const getCurrentPosition = vi.fn((callback: PositionCallback) => { finishGps = callback; });
    const originalGps = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const { result } = renderController(working);
      online = false;
      await act(async () => {
        window.dispatchEvent(new Event("pageshow"));
        await result.current.handleClockIn();
        await result.current.handleClockOut();
        await result.current.handleTrip("depart");
      });
      expect(getTodayClockStatus).not.toHaveBeenCalled();
      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(clockIn).not.toHaveBeenCalled();

      online = true;
      act(() => { void result.current.handleClockOut(); });
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      online = false;
      await act(async () => {
        finishGps({ coords: { latitude: 0, longitude: 0, accuracy: 10 } } as GeolocationPosition);
      });
      expect(clockOut).not.toHaveBeenCalled();
      expect(result.current.submitting).toBe(false);
    } finally {
      if (originalGps) Object.defineProperty(navigator, "geolocation", originalGps);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });
});
