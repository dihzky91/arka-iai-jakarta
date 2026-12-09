/**
 * Fixture sintetis untuk persiapan & verifikasi Fase 2 (Attendance Management).
 * Mengikuti aturan AGENTS.md & TESTING.md:
 * - Tidak memuat data pegawai asli, email/telepon asli, endpoint perangkat, atau koordinat pegawai asli.
 * - Koordinat menggunakan titik referensi demo sintetis Jakarta untuk uji boundary Haversine.
 */

export type Phase2TestId =
  | "A-01"
  | "A-02"
  | "A-03"
  | "A-04"
  | "A-05"
  | "A-06"
  | "A-07"
  | "A-08"
  | "A-09"
  | "R-04";

export interface SyntheticShiftFixture {
  id: string;
  code: string;
  name: string;
  version: number;
  startTime: string; // HH:mm WIB
  endTime: string; // HH:mm WIB
  endDayOffset: 0 | 1;
  lateToleranceMinutes: number;
  archivedAt?: string | null;
}

export interface SyntheticLocationFixture {
  id: number;
  namaLokasi: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  isActive: boolean;
  groupCode?: string;
}

export interface SyntheticUserFixture {
  id: string;
  namaLengkap: string;
  role: "admin" | "staff" | "pejabat" | "viewer";
  isSuperAdmin: boolean;
  isActive: boolean;
  capabilities: string[];
  cohort: "managed_fixed" | "managed_roster" | "legacy_unmanaged";
}

export interface SyntheticAttendanceRawRow {
  id: string;
  userId: string | null;
  dingtalkUserId: string | null;
  dingtalkNama: string | null;
  tanggal: string; // YYYY-MM-DD
  jamMasuk: string | null; // ISO UTC
  jamPulang: string | null; // ISO UTC
  status: "hadir" | "terlambat" | "alpha" | "cuti" | "sakit" | "izin";
  sumber: "arka" | "manual" | "dingtalk";
  modeKerja: "wfo" | "wfh" | "dinas_luar";
  catatan: string | null;
}

export interface Phase2ScenarioSpec {
  testId: Phase2TestId;
  level: "Unit" | "Postgres" | "Unit + Postgres" | "Unit + Integrasi" | "Integrasi" | "Staging DB" | "Manual UI" | "Regresi";
  dependsOnD05: boolean;
  d05Topics: string[];
  summary: string;
  expectedOutcome: string;
}

// ─── 1. SHIFT FIXTURES (A-01, A-02, A-05) ────────────────────────────────────

export const SYNTHETIC_SHIFTS = {
  regularDayV1: {
    id: "shift-ver-reg-v1",
    code: "SHIFT_REG_DAY",
    name: "Shift Reguler Siang",
    version: 1,
    startTime: "09:00",
    endTime: "18:00",
    endDayOffset: 0,
    lateToleranceMinutes: 0,
    archivedAt: null,
  },
  regularDayV2: {
    id: "shift-ver-reg-v2",
    code: "SHIFT_REG_DAY",
    name: "Shift Reguler Siang (Toleransi 15m)",
    version: 2,
    startTime: "08:30",
    endTime: "17:30",
    endDayOffset: 0,
    lateToleranceMinutes: 15,
    archivedAt: null,
  },
  weekendShortV1: {
    id: "shift-ver-wknd-v1",
    code: "SHIFT_WEEKEND",
    name: "Shift Akhir Pekan",
    version: 1,
    startTime: "09:00",
    endTime: "17:00",
    endDayOffset: 0,
    lateToleranceMinutes: 0,
    archivedAt: null,
  },
  overnightV1: {
    id: "shift-ver-night-v1",
    code: "SHIFT_OVERNIGHT",
    name: "Shift Malam Lintas Hari",
    version: 1,
    startTime: "22:00",
    endTime: "06:00",
    endDayOffset: 1,
    lateToleranceMinutes: 10,
    archivedAt: null,
  },
  midnightStartV1: {
    id: "shift-ver-mid-v1",
    code: "SHIFT_MIDNIGHT",
    name: "Shift Mulai Tengah Malam",
    version: 1,
    startTime: "00:00",
    endTime: "08:00",
    endDayOffset: 0,
    lateToleranceMinutes: 120,
    archivedAt: null,
  },
  archivedLegacyV1: {
    id: "shift-ver-arch-v1",
    code: "SHIFT_ARCHIVED",
    name: "Shift Lama Diarsipkan",
    version: 1,
    startTime: "07:00",
    endTime: "15:00",
    endDayOffset: 0,
    lateToleranceMinutes: 0,
    archivedAt: "2026-11-01T00:00:00.000Z",
  },
} satisfies Record<string, SyntheticShiftFixture>;

export const INVALID_SHIFT_CASES = [
  { label: "durasi_nol", startTime: "09:00", endTime: "09:00", endDayOffset: 0, lateToleranceMinutes: 0 },
  { label: "durasi_negatif_same_day", startTime: "18:00", endTime: "09:00", endDayOffset: 0, lateToleranceMinutes: 0 },
  { label: "durasi_24_jam_plus", startTime: "09:00", endTime: "09:00", endDayOffset: 1, lateToleranceMinutes: 0 },
  { label: "toleransi_negatif", startTime: "09:00", endTime: "17:00", endDayOffset: 0, lateToleranceMinutes: -1 },
  { label: "toleransi_lebih_120", startTime: "09:00", endTime: "17:00", endDayOffset: 0, lateToleranceMinutes: 121 },
  { label: "format_jam_invalid", startTime: "25:00", endTime: "17:00", endDayOffset: 0, lateToleranceMinutes: 0 },
] as const;

// ─── 2. LOCATION & GPS BOUNDARY FIXTURES (A-04, A-08) ────────────────────────

export const SYNTHETIC_LOCATIONS = {
  mainOffice: {
    id: 9001,
    namaLokasi: "Kantor Utama Demo (Sintetis)",
    lat: -6.2088,
    lng: 106.8456,
    radiusMeter: 150,
    isActive: true,
    groupCode: "GRP_FIXED_HQ",
  },
  branchSite: {
    id: 9002,
    namaLokasi: "Lokasi Ujian Demo (Sintetis)",
    lat: -6.2245,
    lng: 106.8095,
    radiusMeter: 120,
    isActive: true,
    groupCode: "GRP_FIXED_HQ",
  },
  archivedSite: {
    id: 9003,
    namaLokasi: "Lokasi Diarsipkan Demo",
    lat: -6.195,
    lng: 106.823,
    radiusMeter: 100,
    isActive: false,
    groupCode: "GRP_FIXED_HQ",
  },
  otherGroupSite: {
    id: 9004,
    namaLokasi: "Lokasi Grup Lain Demo",
    lat: -6.2615,
    lng: 106.781,
    radiusMeter: 150,
    isActive: true,
    groupCode: "GRP_ROSTER_OPS",
  },
} satisfies Record<string, SyntheticLocationFixture>;

export const SYNTHETIC_GPS_POINTS = {
  /** 0m dari mainOffice (dalam radius 150m) */
  exactMainOffice: { lat: -6.2088, lng: 106.8456 },
  /** ~149m utara dari mainOffice (tepat di dalam batas 150m) */
  nearBoundaryInsideMain: { lat: -6.20746, lng: 106.8456 },
  /** 150m tepat di batas radius mainOffice (inklusif: distance === radiusMeter) */
  exactBoundaryMain: { lat: -6.207451, lng: 106.8456 },
  /** ~165m utara dari mainOffice (di luar batas 150m) */
  outsideBoundaryMain: { lat: -6.20731, lng: 106.8456 },
  /** 0m dari branchSite (nearest ke branchSite, bukan mainOffice) */
  exactBranchSite: { lat: -6.2245, lng: 106.8095 },
  /** 0m dari otherGroupSite (hanya sah untuk GRP_ROSTER_OPS, ditolak untuk GRP_FIXED_HQ) */
  exactOtherGroupSite: { lat: -6.2615, lng: 106.781 },
} as const;

// ─── 3. USER & ROLE MATRIX FIXTURES (A-07, R-02) ─────────────────────────────

export const SYNTHETIC_USERS = {
  staffManagedFixed: {
    id: "u-synth-fixed-01",
    namaLengkap: "Pegawai Sintetis Fixed",
    role: "staff",
    isSuperAdmin: false,
    isActive: true,
    capabilities: ["absensi:view"],
    cohort: "managed_fixed",
  },
  staffManagedRoster: {
    id: "u-synth-roster-01",
    namaLengkap: "Pegawai Sintetis Roster",
    role: "staff",
    isSuperAdmin: false,
    isActive: true,
    capabilities: ["absensi:view"],
    cohort: "managed_roster",
  },
  staffLegacy: {
    id: "u-synth-legacy-01",
    namaLengkap: "Pegawai Sintetis Legacy",
    role: "staff",
    isSuperAdmin: false,
    isActive: true,
    capabilities: ["absensi:view"],
    cohort: "legacy_unmanaged",
  },
  managerAttendance: {
    id: "u-synth-mgr-01",
    namaLengkap: "Pengelola Absensi Sintetis",
    role: "pejabat",
    isSuperAdmin: false,
    isActive: true,
    capabilities: ["absensi:view", "absensi:manage", "absensi:report_all"],
    cohort: "managed_fixed",
  },
  legacySyncOnlyAdmin: {
    id: "u-synth-sync-01",
    namaLengkap: "Admin Legacy Sync Sintetis",
    role: "admin",
    isSuperAdmin: false,
    isActive: true,
    capabilities: ["absensi:view", "absensi:sync"],
    cohort: "legacy_unmanaged",
  },
  inactiveUser: {
    id: "u-synth-inactive-01",
    namaLengkap: "Akun Nonaktif Sintetis",
    role: "staff",
    isSuperAdmin: false,
    isActive: false,
    capabilities: ["absensi:view"],
    cohort: "managed_fixed",
  },
  superAdmin: {
    id: "u-synth-sa-01",
    namaLengkap: "Super Admin Sintetis",
    role: "admin",
    isSuperAdmin: true,
    isActive: true,
    capabilities: ["absensi:view", "absensi:manage", "absensi:report_all"],
    cohort: "legacy_unmanaged",
  },
} satisfies Record<string, SyntheticUserFixture>;

// ─── 4. GROUP, SCHEDULE & HOLIDAY FIXTURES (A-02, A-03) ──────────────────────

export const SYNTHETIC_FIXED_WEEKDAYS = [
  { isoWeekday: 1, shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id }, // Senin
  { isoWeekday: 2, shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id }, // Selasa
  { isoWeekday: 3, shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id }, // Rabu
  { isoWeekday: 4, shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id }, // Kamis
  { isoWeekday: 5, shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id }, // Jumat
  { isoWeekday: 6, shiftVersionId: null }, // Sabtu: off eksplisit
  { isoWeekday: 7, shiftVersionId: null }, // Minggu: off eksplisit
] as const;

export const SYNTHETIC_ROSTER_DAYS = [
  {
    userId: SYNTHETIC_USERS.staffManagedRoster.id,
    workDate: "2026-12-14",
    state: "published" as const,
    shiftVersionId: SYNTHETIC_SHIFTS.overnightV1.id, // 22:00 - 06:00 +1
  },
  {
    userId: SYNTHETIC_USERS.staffManagedRoster.id,
    workDate: "2026-12-15",
    state: "published" as const,
    shiftVersionId: null, // off eksplisit
  },
  {
    userId: SYNTHETIC_USERS.staffManagedRoster.id,
    workDate: "2026-12-16",
    state: "draft" as const, // belum dipublikasikan -> unresolved_roster
    shiftVersionId: SYNTHETIC_SHIFTS.regularDayV1.id,
  },
  // 2026-12-17 sengaja tidak ada row -> missing -> unresolved_roster
] as const;

export const SYNTHETIC_HOLIDAYS = {
  nationalHoliday: {
    source: "national_holidays" as const,
    workDate: "2026-12-25",
    label: "Hari Raya Natal (Sintetis)",
  },
  cutiBersama: {
    source: "cuti_bersama" as const,
    workDate: "2026-12-24",
    label: "Cuti Bersama Natal (Sintetis)",
  },
  customGroupOff: {
    kind: "off" as const,
    workDate: "2026-12-28",
    label: "Libur Internal Grup (Sintetis)",
  },
  workingOverrideOnNationalHoliday: {
    kind: "working_override" as const,
    workDate: "2026-12-25",
    label: "Piket Hari Libur Nasional (Sintetis)",
  },
} as const;

// ─── 5. MIXED SOURCE & DINGTALK HISTORICAL FIXTURES (A-06, R-04) ─────────────

export const SYNTHETIC_RAW_ATTENDANCE_ROWS: SyntheticAttendanceRawRow[] = [
  // Split source: manual masuk + ARKA pulang pada hari kerja sama
  {
    id: "raw-manual-in-01",
    userId: SYNTHETIC_USERS.staffManagedFixed.id,
    dingtalkUserId: null,
    dingtalkNama: null,
    tanggal: "2026-12-15",
    jamMasuk: "2026-12-15T01:55:00.000Z", // 08:55 WIB
    jamPulang: null,
    status: "hadir",
    sumber: "manual",
    modeKerja: "wfo",
    catatan: "Input manual masuk sintetis",
  },
  {
    id: "raw-arka-out-01",
    userId: SYNTHETIC_USERS.staffManagedFixed.id,
    dingtalkUserId: null,
    dingtalkNama: null,
    tanggal: "2026-12-15",
    jamMasuk: null,
    jamPulang: "2026-12-15T11:10:00.000Z", // 18:10 WIB
    status: "hadir",
    sumber: "arka",
    modeKerja: "wfo",
    catatan: null,
  },
  // Shift malam lintas hari: workDate 2026-12-14, clock-in 21:55 WIB, clock-out 06:05 WIB (+1)
  {
    id: "raw-arka-night-01",
    userId: SYNTHETIC_USERS.staffManagedRoster.id,
    dingtalkUserId: null,
    dingtalkNama: null,
    tanggal: "2026-12-14",
    jamMasuk: "2026-12-14T14:55:00.000Z", // 21:55 WIB
    jamPulang: "2026-12-14T23:05:00.000Z", // 06:05 WIB tanggal 15
    status: "hadir",
    sumber: "arka",
    modeKerja: "wfo",
    catatan: null,
  },
  // Konflik: pulang sebelum masuk
  {
    id: "raw-conflict-order-01",
    userId: SYNTHETIC_USERS.staffManagedFixed.id,
    dingtalkUserId: null,
    dingtalkNama: null,
    tanggal: "2026-12-16",
    jamMasuk: "2026-12-16T04:00:00.000Z", // 11:00 WIB
    jamPulang: "2026-12-16T02:00:00.000Z", // 09:00 WIB (lebih awal dari masuk)
    status: "terlambat",
    sumber: "manual",
    modeKerja: "wfo",
    catatan: "Fixture konflik urutan jam",
  },
  // Historis DingTalk LINKED (punya userId): wajib tetap terbaca di rekap raw, DIKECUALIKAN dari resolver efektif & clock status
  {
    id: "raw-dtk-linked-01",
    userId: SYNTHETIC_USERS.staffManagedFixed.id,
    dingtalkUserId: "dtk-hist-001",
    dingtalkNama: "Pegawai Sintetis Fixed (Historis)",
    tanggal: "2026-12-15",
    jamMasuk: "2026-12-15T01:30:00.000Z",
    jamPulang: "2026-12-15T10:30:00.000Z",
    status: "hadir",
    sumber: "dingtalk",
    modeKerja: "wfo",
    catatan: "Baris historis DingTalk linked",
  },
  // Historis DingTalk UNLINKED (userId = null): wajib tetap terbaca di rekap raw/API lama, tidak memengaruhi efektif
  {
    id: "raw-dtk-unlinked-01",
    userId: null,
    dingtalkUserId: "dtk-hist-unlinked-999",
    dingtalkNama: "Eks Pegawai Historis Sintetis",
    tanggal: "2026-12-15",
    jamMasuk: "2026-12-15T02:00:00.000Z",
    jamPulang: "2026-12-15T11:00:00.000Z",
    status: "hadir",
    sumber: "dingtalk",
    modeKerja: "wfo",
    catatan: "Baris historis DingTalk unlinked",
  },
];

// ─── 6. MATRIKS SKENARIO UJI FASE 2 (A-01 s.d. A-09 + R-04) ──────────────────

export const PHASE2_SCENARIO_MATRIX: Phase2ScenarioSpec[] = [
  {
    testId: "A-01",
    level: "Unit",
    dependsOnD05: false,
    d05Topics: [],
    summary:
      "Parse tanggal/HH:mm & work date WIB pada host timezone non-WIB; shift 22:00–06:00 +1, 00:00, pergantian bulan/tahun, toleransi 0/120, dan penolakan durasi invalid.",
    expectedOutcome:
      "Instant UTC dan work date Jakarta akurat lintas timezone; semua kasus invalid ditolak konsisten.",
  },
  {
    testId: "A-02",
    level: "Unit + Postgres",
    dependsOnD05: true,
    d05Topics: ["aturan 1 shift/work date", "roster missing = unresolved_roster (no fallback)", "effective date mendatang"],
    summary:
      "Fixed 7 weekday + off, roster missing/draft/published, membership [from,to), gap, dua publish, concurrent group/member write, dan overlap shift hari tetangga.",
    expectedOutcome:
      "Resolusi deterministik; lock users + validasi range mencegah overlap membership & bentrok shift lintas tanggal.",
  },
  {
    testId: "A-03",
    level: "Postgres",
    dependsOnD05: true,
    d05Topics: ["precedence libur nasional/cuti bersama", "working_override", "cutoff pembekuan as-of"],
    summary:
      "Libur nasional, cuti bersama, custom off, working_override, perubahan libur setelah freeze, serta regresi Saldo Cuti & Kalender existing.",
    expectedOutcome:
      "Clock & history memakai snapshot/as-of freeze; perubahan mendatang efektif sesuai tanggal; modul Cuti & Kalender tidak regresi.",
  },
  {
    testId: "A-04",
    level: "Unit + Integrasi",
    dependsOnD05: true,
    d05Topics: ["geo policy per group", "coverage GPS & lokasi seed", "clock-out pakai snapshot"],
    summary:
      "GPS tepat batas/di luar radius/tanpa izin, 2 lokasi aktif nearest berbeda, lokasi diarsipkan, lokasi grup lain, WFO wajib/opsional GPS, WFH & Dinas Luar dengan/tanpa catatan.",
    expectedOutcome:
      "Validasi geofence memakai snapshot versi grup; lokasi arsip/grup lain ditolak; clock-out konsisten dengan mode & geofence saat masuk.",
  },
  {
    testId: "A-05",
    level: "Postgres",
    dependsOnD05: true,
    d05Topics: ["window clock-in -4j s.d. akhir & clock-out +8j", "kebijakan clock pada off day", "cutover clock legacy terbuka"],
    summary:
      "Konkurensi 2 clock-in & 2 clock-out, lock work date (pg_advisory_xact_lock), batas window, clock-out shift malam hari sebelumnya, cutover clock legacy terbuka, rollback bila audit gagal.",
    expectedOutcome:
      "Satu write atomik per work date; shift malam memprioritaskan clock-out terbuka; kegagalan audit menggulung transaksi.",
  },
  {
    testId: "A-06",
    level: "Unit + Postgres",
    dependsOnD05: true,
    d05Topics: ["precedence sumber per sisi", "status izin yang diakui"],
    summary:
      "Campuran ARKA + manual lokal dalam satu hari, split masuk/pulang, pulang sebelum masuk, clock-out ARKA setelah masuk manual, serta fixture DingTalk linked & unlinked.",
    expectedOutcome:
      "Precedence per sisi & provenance akurat; konflik ditandai; baris DingTalk historis hanya tampil di rekap raw dan tidak memengaruhi efektif/clock status.",
  },
  {
    testId: "A-07",
    level: "Integrasi",
    dependsOnD05: true,
    d05Topics: ["capability absensi:manage vs legacy absensi:sync", "absensi:view = mine & absensi:report_all = all"],
    summary:
      "Scope mine menolak/mengabaikan userId lain, all butuh absensi:report_all, session inactive ditolak, pagination stabil, API raw lama tetap kompatibel, dashboard & invalidasi tag sinkron.",
    expectedOutcome:
      "Tidak ada eskalasi scope via parameter; kontrak API raw lama dan row unlinked tetap utuh.",
  },
  {
    testId: "A-08",
    level: "Staging DB",
    dependsOnD05: true,
    d05Topics: ["group seed & anggota awal cohort", "lokasi kantor utama & site aktif", "D-01 baseline & D-08 query budget"],
    summary:
      "Seed idempoten dijalankan ulang pada fixture kosong & multi-source; tanggal pre-cutover tidak dimutasi; EXPLAIN index plan & query budget.",
    expectedOutcome:
      "Count dan deterministic key identik pada re-run; data sebelum effective date tetap raw tanpa snapshot rekayasa.",
  },
  {
    testId: "A-09",
    level: "Manual UI",
    dependsOnD05: true,
    d05Topics: ["label status jadwal & scope UI", "aksi Kelola Absensi untuk absensi:manage"],
    summary:
      "Flow /absensi/kelola (Shift, Lokasi, Grup, Roster, Kalender Libur), publish/conflict preview, /absensi & Dashboard widget, mobile cards & tema.",
    expectedOutcome:
      "Label 'Libur', 'Tidak dijadwalkan', 'Roster belum diterbitkan', lintas hari, dan mobile responsive sesuai UI_UX.md.",
  },
  {
    testId: "R-04",
    level: "Regresi",
    dependsOnD05: false,
    d05Topics: [],
    summary:
      "Regresi jalur legacy weekday/weekend, WFO/WFH/Dinas Luar, GPS, rekap raw historis DingTalk linked/unlinked, dashboard cache, dan statistik lama.",
    expectedOutcome:
      "Nilai, jumlah raw, dan bentuk respons API lama setara dengan baseline saat rollout flag off atau untuk cohort legacy.",
  },
];
