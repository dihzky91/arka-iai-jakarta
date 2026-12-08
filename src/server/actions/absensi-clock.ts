"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { absensiConfig, absensiKaryawan, absensiLocations } from "@/server/db/schema";
import {
  getCurrentUserAccess,
  requireSession,
} from "@/server/actions/auth";
import { writeAuditLog } from "@/server/lib/audit";
import { getTodayIsoInJakarta } from "@/lib/utils";
import {
  calculateLateMinutes,
  getShiftForJakartaDate,
  haversineDistanceMeters,
} from "@/lib/absensi-utils";

export type AbsensiLocationItem = {
  id: number;
  namaLokasi: string;
  lat: number;
  lng: number;
  radiusMeter: number;
  isActive: boolean;
};

export type AbsensiConfigData = {
  id: number;
  namaLokasi: string;
  officeLat: number;
  officeLng: number;
  radiusMeter: number;
  wajibGpsWfo: boolean;
  weekdayJamMasuk: string;
  weekdayJamPulang: string;
  weekendJamMasuk: string;
  weekendJamPulang: string;
  toleransiTerlambatMenit: number;
  locations: AbsensiLocationItem[];
};

const DEFAULT_CONFIG: AbsensiConfigData = {
  id: 0,
  namaLokasi: "Kantor IAI Wilayah DKI Jakarta",
  officeLat: -6.2088,
  officeLng: 106.8456,
  radiusMeter: 150,
  wajibGpsWfo: true,
  weekdayJamMasuk: "09:00",
  weekdayJamPulang: "18:00",
  weekendJamMasuk: "09:00",
  weekendJamPulang: "17:00",
  toleransiTerlambatMenit: 0,
  locations: [],
};

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const updateConfigSchema = z.object({
  namaLokasi: z.string().trim().min(2).max(150),
  officeLat: z.number().min(-90).max(90),
  officeLng: z.number().min(-180).max(180),
  radiusMeter: z.number().int().min(20).max(5000),
  wajibGpsWfo: z.boolean(),
  weekdayJamMasuk: z.string().regex(timeRegex, "Format HH:mm"),
  weekdayJamPulang: z.string().regex(timeRegex, "Format HH:mm"),
  weekendJamMasuk: z.string().regex(timeRegex, "Format HH:mm"),
  weekendJamPulang: z.string().regex(timeRegex, "Format HH:mm"),
  toleransiTerlambatMenit: z.number().int().min(0).max(120),
});

const clockInSchema = z.object({
  modeKerja: z.enum(["wfo", "wfh", "dinas_luar"]).default("wfo"),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
});

const clockOutSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  catatan: z.string().trim().max(300).optional(),
});

export async function getAbsensiConfig(): Promise<AbsensiConfigData> {
  const [[row], locationRows] = await Promise.all([
    db.select().from(absensiConfig).limit(1),
    db.select().from(absensiLocations).orderBy(asc(absensiLocations.id)),
  ]);

  const locations: AbsensiLocationItem[] = locationRows.map((loc) => ({
    id: loc.id,
    namaLokasi: loc.namaLokasi,
    lat: loc.lat,
    lng: loc.lng,
    radiusMeter: loc.radiusMeter,
    isActive: loc.isActive,
  }));

  if (!row) return { ...DEFAULT_CONFIG, locations };
  return {
    id: row.id,
    namaLokasi: row.namaLokasi,
    officeLat: row.officeLat,
    officeLng: row.officeLng,
    radiusMeter: row.radiusMeter,
    wajibGpsWfo: row.wajibGpsWfo,
    weekdayJamMasuk: row.weekdayJamMasuk,
    weekdayJamPulang: row.weekdayJamPulang,
    weekendJamMasuk: row.weekendJamMasuk,
    weekendJamPulang: row.weekendJamPulang,
    toleransiTerlambatMenit: row.toleransiTerlambatMenit,
    locations,
  };
}

const createLocationSchema = z.object({
  namaLokasi: z.string().trim().min(2, "Nama lokasi minimal 2 karakter").max(150),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeter: z.number().int().min(20).max(5000).default(150),
});

export async function addAbsensiLocation(
  input: z.infer<typeof createLocationSchema>,
) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canManage =
    access?.isSuperAdmin ||
    access?.capabilities.includes("absensi:manage") ||
    access?.capabilities.includes("absensi:sync");

  if (!canManage) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin menambah lokasi absensi.",
    };
  }

  const parsed = createLocationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data lokasi tidak valid.",
    };
  }

  const [created] = await db
    .insert(absensiLocations)
    .values({
      namaLokasi: parsed.data.namaLokasi,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      radiusMeter: parsed.data.radiusMeter,
      isActive: true,
    })
    .returning();

  if (!created) {
    return {
      ok: false as const,
      error: "Gagal menyimpan lokasi absensi.",
    };
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ABSENSI_LOCATION_CREATED",
    entitasType: "absensi_location",
    entitasId: String(created.id),
    detail: { namaLokasi: parsed.data.namaLokasi },
  });

  revalidatePath("/absensi");
  return { ok: true as const, location: created };
}

export async function deleteAbsensiLocation(id: number) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canManage =
    access?.isSuperAdmin ||
    access?.capabilities.includes("absensi:manage") ||
    access?.capabilities.includes("absensi:sync");

  if (!canManage) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin menghapus lokasi absensi.",
    };
  }

  await db.delete(absensiLocations).where(eq(absensiLocations.id, id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ABSENSI_LOCATION_DELETED",
    entitasType: "absensi_location",
    entitasId: String(id),
    detail: { id },
  });

  revalidatePath("/absensi");
  return { ok: true as const };
}

function evaluateAbsensiLocations(
  latitude: number,
  longitude: number,
  config: AbsensiConfigData,
) {
  const allPoints = [
    {
      namaLokasi: config.namaLokasi,
      lat: config.officeLat,
      lng: config.officeLng,
      radiusMeter: config.radiusMeter,
    },
    ...config.locations
      .filter((loc) => loc.isActive)
      .map((loc) => ({
        namaLokasi: loc.namaLokasi,
        lat: loc.lat,
        lng: loc.lng,
        radiusMeter: loc.radiusMeter,
      })),
  ];

  const evaluated = allPoints.map((pt) => {
    const distance = haversineDistanceMeters(latitude, longitude, pt.lat, pt.lng);
    return { ...pt, distance, withinRadius: distance <= pt.radiusMeter };
  });

  evaluated.sort((a, b) => a.distance - b.distance);
  const matched = evaluated.find((e) => e.withinRadius) ?? null;
  const nearest = evaluated[0]!;
  return { matched, nearest };
}

export async function updateAbsensiConfig(
  input: z.infer<typeof updateConfigSchema>,
) {
  const session = await requireSession();
  const access = await getCurrentUserAccess();
  const canManage =
    access?.isSuperAdmin ||
    access?.capabilities.includes("absensi:manage") ||
    access?.capabilities.includes("absensi:sync");

  if (!canManage) {
    return {
      ok: false as const,
      error: "Anda tidak memiliki izin mengubah pengaturan absensi.",
    };
  }

  const parsed = updateConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data pengaturan tidak valid.",
    };
  }

  const [existing] = await db.select().from(absensiConfig).limit(1);
  if (existing) {
    await db
      .update(absensiConfig)
      .set({
        ...parsed.data,
        updatedBy: session.user.id,
        updatedAt: new Date(),
      })
      .where(eq(absensiConfig.id, existing.id));
  } else {
    await db.insert(absensiConfig).values({
      ...parsed.data,
      updatedBy: session.user.id,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ABSENSI_CONFIG_UPDATED",
    entitasType: "absensi_config",
    entitasId: String(existing?.id ?? "default"),
    detail: parsed.data,
  });

  revalidatePath("/absensi");
  revalidatePath("/dashboard");

  return { ok: true as const };
}

export type TodayClockStatus = {
  tanggal: string;
  shift: {
    isWeekend: boolean;
    label: string;
    jamMasuk: string;
    jamPulang: string;
  };
  config: AbsensiConfigData;
  record: {
    id: string;
    jamMasuk: string | null;
    jamPulang: string | null;
    status: string;
    modeKerja: "wfo" | "wfh" | "dinas_luar";
    keterlambatanMenit: number;
    jarakMasukMeter: number | null;
    jarakPulangMeter: number | null;
    catatan: string | null;
  } | null;
};

export async function getTodayClockStatus(): Promise<TodayClockStatus | null> {
  const session = await requireSession();
  const today = getTodayIsoInJakarta();
  const [config, rows] = await Promise.all([
    getAbsensiConfig(),
    db
      .select()
      .from(absensiKaryawan)
      .where(
        and(
          eq(absensiKaryawan.userId, session.user.id),
          eq(absensiKaryawan.tanggal, today),
          inArray(absensiKaryawan.sumber, ["arka", "manual", "dingtalk"]),
        ),
      )
      .limit(1),
  ]);

  const shift = getShiftForJakartaDate(today, config);
  const rec = rows[0] ?? null;

  return {
    tanggal: today,
    shift,
    config,
    record: rec
      ? {
          id: rec.id,
          jamMasuk: rec.jamMasuk ? rec.jamMasuk.toISOString() : null,
          jamPulang: rec.jamPulang ? rec.jamPulang.toISOString() : null,
          status: rec.status,
          modeKerja: rec.modeKerja,
          keterlambatanMenit: rec.keterlambatanMenit ?? 0,
          jarakMasukMeter: rec.jarakMasukMeter ?? null,
          jarakPulangMeter: rec.jarakPulangMeter ?? null,
          catatan: rec.catatan ?? null,
        }
      : null,
  };
}

export async function clockIn(input: z.infer<typeof clockInSchema>) {
  const session = await requireSession();
  const parsed = clockInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock In tidak valid.",
    };
  }

  const { modeKerja, latitude, longitude, catatan } = parsed.data;
  const today = getTodayIsoInJakarta();
  const config = await getAbsensiConfig();

  // Cek apakah sudah clock-in hari ini
  const [existing] = await db
    .select()
    .from(absensiKaryawan)
    .where(
      and(
        eq(absensiKaryawan.userId, session.user.id),
        eq(absensiKaryawan.tanggal, today),
        eq(absensiKaryawan.sumber, "arka"),
      ),
    )
    .limit(1);

  if (existing?.jamMasuk) {
    return {
      ok: false as const,
      error: "Anda sudah melakukan Clock In hari ini.",
    };
  }

  // Validasi catatan untuk WFH / Dinas Luar
  if ((modeKerja === "wfh" || modeKerja === "dinas_luar") && (!catatan || catatan.length < 3)) {
    return {
      ok: false as const,
      error: `Catatan wajib diisi untuk mode ${modeKerja === "wfh" ? "WFH" : "Dinas Luar"}.`,
    };
  }

  // Hitung jarak GPS terhadap semua titik lokasi aktif (kantor utama + lokasi tambahan)
  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const locationEval = hasCoords
    ? evaluateAbsensiLocations(latitude, longitude, config)
    : null;
  const jarakMeter = locationEval
    ? (locationEval.matched?.distance ?? locationEval.nearest.distance)
    : null;

  // Validasi GPS radius untuk WFO
  if (modeKerja === "wfo" && config.wajibGpsWfo) {
    if (!hasCoords || !locationEval) {
      return {
        ok: false as const,
        error:
          "Lokasi GPS wajib diaktifkan untuk Clock In WFO. Izinkan akses lokasi di browser Anda.",
      };
    }
    if (!locationEval.matched) {
      return {
        ok: false as const,
        error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter). Gunakan mode WFH atau Dinas Luar jika sedang di luar kantor.`,
      };
    }
  }

  const now = new Date();
  const shift = getShiftForJakartaDate(today, config);
  const keterlambatanMenit = calculateLateMinutes(
    now,
    today,
    shift.jamMasuk,
    config.toleransiTerlambatMenit,
  );

  const status =
    modeKerja === "dinas_luar"
      ? "dinas_luar"
      : keterlambatanMenit > 0
        ? "terlambat"
        : "hadir";

  const id = existing?.id ?? crypto.randomUUID();
  if (existing) {
    await db
      .update(absensiKaryawan)
      .set({
        jamMasuk: now,
        status,
        modeKerja,
        keterlambatanMenit,
        latMasuk: hasCoords ? latitude : null,
        lngMasuk: hasCoords ? longitude : null,
        jarakMasukMeter: jarakMeter,
        catatan: catatan || existing.catatan,
        updatedAt: now,
      })
      .where(eq(absensiKaryawan.id, existing.id));
  } else {
    await db.insert(absensiKaryawan).values({
      id,
      userId: session.user.id,
      tanggal: today,
      jamMasuk: now,
      status,
      modeKerja,
      keterlambatanMenit,
      sumber: "arka",
      latMasuk: hasCoords ? latitude : null,
      lngMasuk: hasCoords ? longitude : null,
      jarakMasukMeter: jarakMeter,
      catatan: catatan || null,
      updatedAt: now,
    });
  }

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ABSENSI_CLOCK_IN",
    entitasType: "absensi_karyawan",
    entitasId: id,
    detail: {
      tanggal: today,
      modeKerja,
      status,
      keterlambatanMenit,
      jarakMeter,
    },
  });

  revalidatePath("/dashboard");
  revalidatePath("/absensi");

  return {
    ok: true as const,
    data: {
      id,
      jamMasuk: now.toISOString(),
      status,
      keterlambatanMenit,
      jarakMeter,
    },
  };
}

export async function clockOut(input: z.infer<typeof clockOutSchema>) {
  const session = await requireSession();
  const parsed = clockOutSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? "Data Clock Out tidak valid.",
    };
  }

  const { latitude, longitude, catatan } = parsed.data;
  const today = getTodayIsoInJakarta();
  const config = await getAbsensiConfig();

  const [existing] = await db
    .select()
    .from(absensiKaryawan)
    .where(
      and(
        eq(absensiKaryawan.userId, session.user.id),
        eq(absensiKaryawan.tanggal, today),
        eq(absensiKaryawan.sumber, "arka"),
      ),
    )
    .limit(1);

  if (!existing || !existing.jamMasuk) {
    return {
      ok: false as const,
      error: "Anda belum melakukan Clock In hari ini.",
    };
  }

  if (existing.jamPulang) {
    return {
      ok: false as const,
      error: "Anda sudah melakukan Clock Out hari ini.",
    };
  }

  const hasCoords = typeof latitude === "number" && typeof longitude === "number";
  const locationEval = hasCoords
    ? evaluateAbsensiLocations(latitude, longitude, config)
    : null;
  const jarakMeter = locationEval
    ? (locationEval.matched?.distance ?? locationEval.nearest.distance)
    : null;

  // WFO may clock out at any active attendance location.
  if (existing.modeKerja === "wfo" && config.wajibGpsWfo) {
    if (!locationEval) {
      return {
        ok: false as const,
        error: "Lokasi GPS wajib diaktifkan untuk Clock Out WFO.",
      };
    }
    if (!locationEval.matched) {
      return {
        ok: false as const,
        error: `Anda berada ${locationEval.nearest.distance} meter dari lokasi terdekat (${locationEval.nearest.namaLokasi}, maksimal ${locationEval.nearest.radiusMeter} meter).`,
      };
    }
  }

  const now = new Date();
  const mergedCatatan = catatan
    ? existing.catatan
      ? `${existing.catatan} | Pulang: ${catatan}`
      : `Pulang: ${catatan}`
    : existing.catatan;

  await db
    .update(absensiKaryawan)
    .set({
      jamPulang: now,
      latPulang: hasCoords ? latitude : null,
      lngPulang: hasCoords ? longitude : null,
      jarakPulangMeter: jarakMeter,
      catatan: mergedCatatan,
      updatedAt: now,
    })
    .where(eq(absensiKaryawan.id, existing.id));

  await writeAuditLog({
    userId: session.user.id,
    aksi: "ABSENSI_CLOCK_OUT",
    entitasType: "absensi_karyawan",
    entitasId: existing.id,
    detail: { tanggal: today, jarakMeter },
  });

  revalidatePath("/dashboard");
  revalidatePath("/absensi");

  return {
    ok: true as const,
    data: {
      id: existing.id,
      jamPulang: now.toISOString(),
      jarakMeter,
    },
  };
}
