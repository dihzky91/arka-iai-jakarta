/**
 * Fixture sintetis Fase 3 (Attendance Correction) — tanpa PII, koordinat
 * pegawai asli, endpoint perangkat, atau secret apa pun.
 */

export const phase3Users = {
  requester: { id: "u-req", namaLengkap: "Pemohon Uji", role: "staff" },
  approverAssigned: {
    id: "u-appr",
    namaLengkap: "Approver Uji",
    role: "staff",
  },
  approverWithoutCapability: {
    id: "u-appr-nocap",
    namaLengkap: "Approver Tanpa Izin",
    role: "admin",
  },
  approverInactive: {
    id: "u-appr-inactive",
    namaLengkap: "Approver Nonaktif",
    role: "staff",
  },
  otherApprover: {
    id: "u-appr-other",
    namaLengkap: "Approver Lain",
    role: "staff",
  },
  manager: { id: "u-manager", namaLengkap: "Pengelola Absensi", role: "staff" },
  superAdmin: { id: "u-super", namaLengkap: "Super Admin", role: "admin" },
} as const;

export const phase3CorrectionCases = {
  validBothSides: {
    workDate: "2026-12-08",
    proposedInAt: "2026-12-08T09:00:00+07:00",
    proposedOutAt: "2026-12-08T18:00:00+07:00",
    reason: "Lupa clock-in karena perangkat mati.",
    clientRequestId: "cr-valid-both",
  },
  validOneSide: {
    workDate: "2026-12-08",
    proposedOutAt: "2026-12-08T18:00:00+07:00",
    reason: "Lupa clock-out.",
    clientRequestId: "cr-valid-one",
  },
  emptySides: {
    workDate: "2026-12-08",
    reason: "Tanpa sisi koreksi.",
    clientRequestId: "cr-empty",
  },
  outBeforeIn: {
    workDate: "2026-12-08",
    proposedInAt: "2026-12-08T18:00:00+07:00",
    proposedOutAt: "2026-12-08T09:00:00+07:00",
    reason: "Urutan waktu terbalik.",
    clientRequestId: "cr-out-before-in",
  },
  overnight: {
    workDate: "2026-12-08",
    proposedInAt: "2026-12-08T22:00:00+07:00",
    proposedOutAt: "2026-12-09T06:00:00+07:00",
    reason: "Shift malam lintas hari.",
    clientRequestId: "cr-overnight",
  },
} as const;
