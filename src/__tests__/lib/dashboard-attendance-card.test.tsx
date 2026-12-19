import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clockIn,
  clockInPenugasan,
  clockOut,
  getTodayClockStatus,
  recordTrip,
  type PenugasanSessionStatus,
  type TodayClockStatus,
} from "@/server/actions/absensi-clock";
import { DashboardAttendanceCard } from "@/components/dashboard/DashboardAttendanceCard";

vi.mock("@/server/actions/absensi-clock", () => ({
  clockIn: vi.fn(),
  clockOut: vi.fn(),
  clockInPenugasan: vi.fn(),
  clockOutPenugasan: vi.fn(),
  recordTrip: vi.fn(),
  getTodayClockStatus: vi.fn(),
}));

const DATE = "2026-12-18";

const base: TodayClockStatus = {
  tanggal: DATE,
  shift: { isWeekend: false, label: "Pagi", jamMasuk: "09:00", jamPulang: "18:00" },
  config: {
    id: 1,
    namaLokasi: "Kantor Uji",
    officeLat: 0,
    officeLng: 0,
    radiusMeter: 150,
    wajibGpsWfo: true,
    weekdayJamMasuk: "09:00",
    weekdayJamPulang: "18:00",
    weekendJamMasuk: "09:00",
    weekendJamPulang: "18:00",
    toleransiTerlambatMenit: 0,
    locations: [],
  },
  record: null,
};

const record: NonNullable<TodayClockStatus["record"]> = {
  id: "record-test",
  jamMasuk: "2026-12-18T02:00:00Z",
  jamPulang: null,
  status: "hadir",
  modeKerja: "wfo",
  keterlambatanMenit: 0,
};
const working: TodayClockStatus = { ...base, record };
const done: TodayClockStatus = { ...base, record: { ...record, jamPulang: "2026-12-18T11:00:00Z" } };

type Managed = NonNullable<TodayClockStatus["managed"]>;
const managed = (over: Partial<Managed> = {}) =>
  ({
    isManaged: true,
    workDate: DATE,
    calendarDate: DATE,
    scheduleState: "scheduled",
    allowedModes: ["wfo", "wfh", "dinas_luar"],
    requireWfoGps: true,
    locations: [],
    canClockIn: true,
    canClockOut: true,
    blockReason: null,
    conflictReason: null,
    holidayLabel: null,
    groupName: "Grup Uji",
    outsideSchedule: false,
    penugasanOptions: [],
    penugasanSessions: [],
    linkedPenugasan: null,
    checkInSource: null,
    checkOutSource: null,
    endDayOffset: 0,
    ...over,
  }) as unknown as Managed;

const penugasan = {
  id: "p1",
  kode: "PNG-UJI",
  judulKegiatan: "Ujian Malam Sintetis",
  jenis: "pengawas_ujian",
  tanggal: DATE,
  jamMulai: "19:00",
  jamSelesai: "21:00",
};
const session = (over: Partial<PenugasanSessionStatus> = {}) =>
  ({
    penugasan,
    jamMasuk: null,
    jamPulang: null,
    modeKerja: null,
    canClockIn: true,
    canClockOut: false,
    blockReason: null,
    ...over,
  }) as PenugasanSessionStatus;

// @testing-library/dom tidak terpasang, jadi memakai createRoot + query DOM kecil.
let container: HTMLDivElement;
let root: Root;
function render(element: ReactElement) {
  act(() => root.render(element));
  return { container };
}
const matches = (value: string, query: string | RegExp) =>
  typeof query === "string" ? value === query : query.test(value);
const textOf = (node: Element) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
const nameOf = (node: Element) => node.getAttribute("aria-label") ?? textOf(node);
function find(selector: string, name: string | RegExp) {
  return [...container.querySelectorAll<HTMLElement>(selector)].find((n) => matches(nameOf(n), name)) ?? null;
}
// Elemen terdalam yang teksnya cocok.
function queryText(query: string | RegExp) {
  return (
    [...container.querySelectorAll<HTMLElement>("*")].find(
      (n) => matches(textOf(n), query) && ![...n.children].some((child) => matches(textOf(child), query)),
    ) ?? null
  );
}
const screen = {
  getByText: (query: string | RegExp) => {
    const node = queryText(query);
    if (!node) throw new Error(`Teks tidak ditemukan: ${query}`);
    return node;
  },
  queryByText: queryText,
  queryByRole: (role: "button" | "textbox" | "progressbar", options?: { name?: string | RegExp }) => {
    const selector = { button: "button", textbox: "input", progressbar: '[role="progressbar"]' }[role];
    return options?.name ? find(selector, options.name) : container.querySelector<HTMLElement>(selector);
  },
};
const click = (node: Element) => (node as HTMLElement).click();

const show = (status: TodayClockStatus | null) => render(<DashboardAttendanceCard initialStatus={status} />);
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const details = () => screen.getByText("Detail absensi").closest("details")!;

let online = true;
const getCurrentPosition = vi.fn();
const originalGps = Object.getOwnPropertyDescriptor(navigator, "geolocation");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  online = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T04:00:00Z"));
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  getCurrentPosition.mockReset().mockImplementation((ok: PositionCallback) =>
    ok({ coords: { latitude: 0, longitude: 0, accuracy: 10 } } as GeolocationPosition),
  );
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
  vi.mocked(getTodayClockStatus).mockResolvedValue(base);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  if (originalGps) Object.defineProperty(navigator, "geolocation", originalGps);
  else Reflect.deleteProperty(navigator, "geolocation");
});

describe("DashboardAttendanceCard state utama", () => {
  it("tidak merender tanpa status", () => {
    expect(show(null).container).toBeEmptyDOMElement();
  });

  it("belum clock in: mode, GPS, catatan, tombol masuk, detail tertutup", () => {
    show(base);
    expect(screen.getByText("Belum Clock In")).toBeInTheDocument();
    expect(button("Clock In")).toBeEnabled();
    expect(button("Clock In")).toHaveClass("bg-emerald-700");
    expect(button(/WFH/)).toBeInTheDocument();
    expect(button("Cek GPS")).toHaveClass("min-h-11");
    expect(find("input", "Catatan absensi")).toBeInTheDocument();
    expect(details()).not.toHaveAttribute("open");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("WFH note validation is inline and prevents GPS/server mutation", async () => {
    show(base);
    act(() => button(/WFH/)!.click());
    await act(async () => { button("Clock In")!.click(); });
    const note = find("input", "Catatan absensi");
    expect(note).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Catatan minimal 3 karakter untuk mode WFH.")).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(clockIn).not.toHaveBeenCalled();
    act(() => button(/WFO/)!.click());
    expect(note).not.toHaveAttribute("aria-invalid");
  });

  it("sedang bekerja: tombol pulang, progres dan mulai dinas di dalam detail", () => {
    show(working);
    expect(screen.getByText("Sedang Bekerja")).toBeInTheDocument();
    expect(button("Clock Out")).toBeEnabled();
    expect(button(/WFH/)).not.toBeInTheDocument();
    expect(details()).toContainElement(screen.queryByRole("progressbar")!);
    expect(details()).toContainElement(screen.getByText("Mulai Dinas Luar"));
  });

  it("absensi selesai: ringkasan tanpa form", () => {
    show(done);
    expect(screen.getByText("Absensi Selesai")).toBeInTheDocument();
    expect(screen.getByText("9j 0m")).toBeInTheDocument();
    expect(button("Clock In")).not.toBeInTheDocument();
    expect(button("Clock Out")).not.toBeInTheDocument();
    expect(button("Cek GPS")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("DashboardAttendanceCard state khusus", () => {
  it("1. hari libur", () => {
    show({
      ...base,
      shift: { ...base.shift, label: "Libur", jamMasuk: "-", jamPulang: "-" },
      managed: managed({ holidayLabel: "Libur Uji", canClockIn: false }),
    });
    expect(screen.getByText(/Libur: Libur Uji/)).toBeInTheDocument();
    expect(button("Clock In")).toBeDisabled();
  });

  it("2. diblokir dengan alasan", () => {
    show({ ...base, managed: managed({ canClockIn: false, blockReason: "Belum dalam jendela absensi." }) });
    expect(screen.getByText("Belum dalam jendela absensi.")).toBeVisible();
    expect(button("Clock In")).toBeDisabled();
  });

  it("3. di luar jadwal tanpa penugasan", () => {
    show({ ...base, managed: managed({ outsideSchedule: true, blockReason: "Di luar jadwal." }) });
    expect(find("a", "Buka Penugasan")).toHaveClass("min-h-11");
    expect(button("Clock In")).toBeDisabled();
  });

  it("4. di luar jadwal dengan penugasan: wajib memilih", () => {
    show({
      ...base,
      managed: managed({
        outsideSchedule: true,
        penugasanOptions: [penugasan, { ...penugasan, id: "p2" }] as Managed["penugasanOptions"],
      }),
    });
    expect(screen.getByText("Penugasan di luar jadwal")).toBeInTheDocument();
    expect(button("Clock In")).toBeDisabled();
  });

  it("5. hadir di luar jadwal dengan penugasan tertaut", () => {
    show({
      ...working,
      managed: managed({ outsideSchedule: true, linkedPenugasan: penugasan as Managed["linkedPenugasan"] }),
    });
    expect(screen.getByText("Hadir di Luar Jadwal")).toBeVisible();
    expect(details()).toContainElement(find("a", "PNG-UJI")!);
  });

  it("6. konflik pencatatan tetap terlihat setelah selesai", () => {
    show({ ...done, managed: managed({ conflictReason: "AMBIGUOUS_WORK_DATE" }) });
    expect(screen.getByText(/konflik pencatatan \(AMBIGUOUS_WORK_DATE\)/)).toBeVisible();
  });

  it("7. shift lintas hari menampilkan work date", () => {
    show({ ...working, managed: managed({ workDate: "2026-12-17", endDayOffset: 1 }) });
    expect(screen.getByText("Work date 2026-12-17")).toBeVisible();
    expect(screen.getByText(/\(\+1 hari\)/)).toBeInTheDocument();
  });

  it("8. terlambat dengan sumber ARKA dan manual", () => {
    show({
      ...done,
      record: { ...done.record!, keterlambatanMenit: 12 },
      managed: managed({ checkInSource: "arka", checkOutSource: "manual" }),
    });
    expect(screen.getByText("Terlambat 12 mnt")).toBeVisible();
    expect(screen.getByText("Masuk: ARKA")).toBeInTheDocument();
    expect(screen.getByText("Pulang: Manual")).toBeInTheDocument();
  });

  it("9. dinas luar aktif tampil di luar detail", () => {
    show({ ...working, trip: { id: 1, action: "depart" } });
    expect(details()).not.toContainElement(screen.getByText("Dinas Luar aktif"));
    expect(button("Tiba di Tujuan")).toBeInTheDocument();
    expect(button("Selesai Dinas")).toBeInTheDocument();
    expect(button("Clock Out dari Dinas")).toBeInTheDocument();
  });

  it("10. sesi penugasan malam tetap terbuka setelah shift reguler selesai", () => {
    show({ ...done, managed: managed({ penugasanSessions: [session()] }) });
    const action = button("Clock In Penugasan Ujian Malam Sintetis")!;
    expect(details()).not.toContainElement(action);
    expect(action).toBeEnabled();
  });

  it("10b. sesi penugasan yang sudah ditutup masuk detail", () => {
    const closed = session({
      canClockIn: false,
      jamMasuk: "2026-12-18T12:00:00Z",
      jamPulang: "2026-12-18T14:00:00Z",
    });
    show({ ...done, managed: managed({ penugasanSessions: [closed] }) });
    expect(details()).toContainElement(find("section", "Sesi Penugasan")!);
  });

  it("11. GPS ditolak menampilkan tautan koreksi dan tidak memanggil server", async () => {
    getCurrentPosition.mockImplementation((_ok: PositionCallback, fail: PositionErrorCallback) =>
      fail({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
    );
    show(base);
    await act(async () => { click(button("Clock In")!); });
    expect(screen.getByText(/Izin lokasi ditolak/)).toBeVisible();
    expect(find("a", "Ajukan koreksi")).toHaveClass("min-h-11");
    expect(clockIn).not.toHaveBeenCalled();
  });

  it("12. di luar radius", async () => {
    getCurrentPosition.mockImplementation((ok: PositionCallback) =>
      ok({ coords: { latitude: 1, longitude: 1, accuracy: 10 } } as GeolocationPosition),
    );
    show(base);
    await act(async () => { click(button("Cek GPS")!); });
    expect(screen.getByText("Di luar jangkauan lokasi")).toBeInTheDocument();
  });

  it("13. proses kirim mengunci tombol lalu menampilkan sukses", async () => {
    let resolve!: (value: Awaited<ReturnType<typeof clockOut>>) => void;
    vi.mocked(clockOut).mockReturnValue(new Promise((done) => { resolve = done; }));
    vi.mocked(getTodayClockStatus).mockResolvedValue(done);
    show(working);
    await act(async () => { click(button("Clock Out")!); });
    expect(button("Clock Out")).toBeDisabled();
    await act(async () => { resolve({ ok: true, data: { jamPulang: "2026-12-18T11:00:00Z" } } as never); });
    expect(screen.getByText("Clock Out Berhasil!")).toBeInTheDocument();
    expect(screen.getByText("Absensi Selesai")).toBeInTheDocument();
    expect(clockOut).toHaveBeenCalledTimes(1);
  });

  it("14. offline: indikator tampil dan aksi diblokir controller", async () => {
    show({ ...done, record: null, managed: managed({ penugasanSessions: [session()] }) });
    online = false;
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(screen.getByText(/Anda sedang offline/)).toBeVisible();
    await act(async () => {
      click(button("Clock In")!);
      click(button(/Clock In Penugasan/)!);
    });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(clockIn).not.toHaveBeenCalled();
    expect(clockInPenugasan).not.toHaveBeenCalled();
    expect(recordTrip).not.toHaveBeenCalled();
    online = true;
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(screen.queryByText(/Anda sedang offline/)).not.toBeInTheDocument();
  });
});
