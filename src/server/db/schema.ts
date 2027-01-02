import {
  pgTable,
  text,
  timestamp,
  boolean,
  date,
  time,
  integer,
  doublePrecision,
  numeric,
  serial,
  pgEnum,
  uuid,
  varchar,
  jsonb,
  uniqueIndex,
  index,
  primaryKey,
  check,
  smallint,
  bigserial,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { FormField } from "@/components/ppl-evaluasi/form-builder/types";
import { ACCOUNT_KINDS } from "@/lib/account-kind";

export interface MateriItem {
  judul: string;
  deskripsi: string;
  durasiMenit: number;
  urutan: number;
}

// â”€â”€â”€ ENUMS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const roleEnum = pgEnum("role", ["admin", "staff", "pejabat", "viewer"]);

// Status workflow surat keluar (stepper 5 tahap)
export const statusSuratKeluarEnum = pgEnum("status_surat_keluar", [
  "draft",
  "permohonan_persetujuan",
  "reviu",
  "pengarsipan",
  "selesai",
  "dibatalkan",
]);

export const statusSuratMasukEnum = pgEnum("status_surat_masuk", [
  "diterima",
  "diproses",
  "diarsip",
  "dibatalkan",
]);

export const statusDisposisiEnum = pgEnum("status_disposisi", [
  "belum_dibaca",
  "dibaca",
  "diproses",
  "selesai",
]);

export const jenisSuratEnum = pgEnum("jenis_surat", [
  "undangan",
  "pemberitahuan",
  "permohonan",
  "keputusan",
  "mou",
  "balasan",
  "edaran",
  "keterangan",
  "tugas",
  "invoice",
  "lainnya",
]);

export const statusPernikahanEnum = pgEnum("status_pernikahan", [
  "BM",
  "M",
  "C",
  "D",
  "J",
]);

export const genderEnum = pgEnum("gender", ["Laki-laki", "Perempuan"]);

export const accountKindEnum = pgEnum("account_kind", ACCOUNT_KINDS);

export const jenisPegawaiEnum = pgEnum("jenis_pegawai", [
  "Tetap",
  "Kontrak",
  "Magang",
  "Paruh Waktu",
]);

export const kategoriKegiatanEnum = pgEnum("kategori_kegiatan", [
  "Workshop",
  "Brevet AB",
  "Brevet C",
  "BFA",
  "Lainnya",
]);

export const statusEventEnum = pgEnum("status_event", [
  "aktif",
  "dibatalkan",
  "ditunda",
  "arsip",
]);

export const projectTypeEnum = pgEnum("project_type", [
  "Workshop",
  "Seminar",
  "Lokakarya",
  "Pelatihan",
  "Lainnya",
  "brevet_ab",
  "brevet_c",
  "bfa",
]);

export const statusPesertaEnum = pgEnum("status_peserta", ["aktif", "dicabut"]);

export const projectTaskStatusEnum = pgEnum("project_task_status", [
  "todo",
  "in_progress",
  "done",
]);

export const tipePelaksanaanEnum = pgEnum("tipe_pelaksanaan", [
  "online",
  "offline",
  "hybrid",
]);

export type TemplateFieldKey =
  | "namaPeserta"
  | "noSertifikat"
  | "namaKegiatan"
  | "kategori"
  | "tanggalKegiatan"
  | "lokasi"
  | "skp"
  | "qrCode"
  | "signature1Nama"
  | "signature1Jabatan"
  | "signature2Nama"
  | "signature2Jabatan"
  | "signature3Nama"
  | "signature3Jabatan";

export type TemplateFieldPosition = {
  enabled: boolean;
  x: number;
  y: number;
  width?: number;
  fontSize: number;
  fontWeight: "normal" | "bold";
  fontStyle: "normal" | "italic";
  fontFamily: "Helvetica" | "Times-Roman" | "Courier";
  color: string;
  align: "left" | "center" | "right";
};

export type TemplateFieldMap = Partial<
  Record<TemplateFieldKey, TemplateFieldPosition>
>;

// â”€â”€â”€ DIVISI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const divisi = pgTable("divisi", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 150 }).notNull(),
  kode: varchar("kode", { length: 20 }).unique(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Dynamic role foundation. `users.role` tetap disimpan sementara sebagai
// compatibility field untuk flow lama dan session Better Auth.
export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 150 }).notNull(),
  kode: varchar("kode", { length: 50 }).notNull().unique(),
  isSystem: boolean("is_system").default(false).notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const roleCapabilities = pgTable(
  "role_capabilities",
  {
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    capability: varchar("capability", { length: 100 }).notNull(),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.roleId, t.capability],
      name: "role_capabilities_pk",
    }),
    capabilityIdx: index("role_capabilities_capability_idx").on(t.capability),
  }),
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.userId, t.roleId],
      name: "user_roles_pk",
    }),
    roleIdx: index("user_roles_role_idx").on(t.roleId),
  }),
);

export const userCapabilityOverrides = pgTable(
  "user_capability_overrides",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    capability: varchar("capability", { length: 100 }).notNull(),
    effect: varchar("effect", { length: 10 }).notNull(), // "grant" | "revoke"
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.userId, t.capability],
      name: "user_capability_overrides_pk",
    }),
  }),
);

// â”€â”€â”€ DASHBOARD PREFERENCES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const userDashboardPreferences = pgTable(
  "user_dashboard_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    widgetKey: varchar("widget_key", { length: 50 }).notNull(),
    visible: boolean("visible").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    userIdx: index("user_dashboard_pref_user_idx").on(t.userId),
    uniq: uniqueIndex("user_dashboard_pref_unique").on(t.userId, t.widgetKey),
  }),
);

// â”€â”€â”€ USERS (akun login + data dasar pegawai) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  // "name" di Better Auth di-mapping ke kolom ini via user.fields.name
  namaLengkap: varchar("nama_lengkap", { length: 200 }).notNull(),
  email: varchar("email", { length: 150 }).unique().notNull(),
  // Wajib ada untuk Better Auth â€” kita tidak pakai verifikasi email, default true
  emailVerified: boolean("email_verified").notNull().default(false),
  emailPribadi: varchar("email_pribadi", { length: 150 }),
  noHp: varchar("no_hp", { length: 20 }),
  role: roleEnum("role").default("staff"),
  isSuperAdmin: boolean("is_super_admin").default(false).notNull(),
  roleId: integer("role_id").references(() => roles.id),
  divisiId: integer("divisi_id").references(() => divisi.id),
  jabatan: varchar("jabatan", { length: 150 }),
  levelJabatan: varchar("level_jabatan", { length: 50 }),
  accountKind: accountKindEnum("account_kind").notNull().default("unclassified"),
  jenisPegawai: jenisPegawaiEnum("jenis_pegawai"),
  tanggalMasuk: date("tanggal_masuk"),
  avatarUrl: text("avatar_url"),
  qrContactUrl: text("qr_contact_url"),
  isActive: boolean("is_active").default(true),
  activatedAt: timestamp("activated_at"),
  dingtalkUserId: text("dingtalk_user_id"),
  colorTheme: varchar("color_theme", { length: 20 }).default("ocean").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ BETTER AUTH tables (sessions, accounts, verification) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Better Auth menyimpan credentials/session di tabel terpisah dari `users`.
// Tabel `users` di atas adalah data domain (pegawai) â€” di-link via userId.

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at").defaultNow(),
    aaguid: text("aaguid"),
  },
  (t) => ({
    userIdx: index("passkey_user_id_idx").on(t.userId),
    credentialIdx: index("passkey_credential_id_idx").on(t.credentialID),
  }),
);

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 1: Biodata â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiBiodata = pgTable("pegawai_biodata", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull()
    .unique(),
  noKtp: varchar("no_ktp", { length: 20 }),
  gender: genderEnum("gender"),
  statusPernikahan: statusPernikahanEnum("status_pernikahan"),
  tempatLahir: varchar("tempat_lahir", { length: 100 }),
  tanggalLahir: date("tanggal_lahir"),
  alamatTinggal: text("alamat_tinggal"),
  kodePos: varchar("kode_pos", { length: 10 }),
  provinsi: varchar("provinsi", { length: 100 }),
  kotaKabupaten: varchar("kota_kabupaten", { length: 100 }),
  alamatKtp: text("alamat_ktp"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 2: Kelengkapan Karyawan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiKelengkapan = pgTable("pegawai_kelengkapan", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull()
    .unique(),
  fotoUrl: text("foto_url"),
  ktpUrl: text("ktp_url"),
  npwpUrl: text("npwp_url"),
  bpjsUrl: text("bpjs_url"),
  ijazahUrl: text("ijazah_url"),
  dokumenLainUrl: text("dokumen_lain_url"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 3: Data Keluarga â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiKeluarga = pgTable("pegawai_keluarga", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull(),
  hubungan: varchar("hubungan", { length: 50 }),
  namaAnggota: varchar("nama_anggota", { length: 200 }).notNull(),
  tempatLahir: varchar("tempat_lahir", { length: 100 }),
  tanggalLahir: date("tanggal_lahir"),
  pekerjaan: varchar("pekerjaan", { length: 150 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 4: Riwayat Pendidikan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiPendidikan = pgTable("pegawai_pendidikan", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull(),
  jenjang: varchar("jenjang", { length: 20 }),
  namaInstitusi: varchar("nama_institusi", { length: 200 }),
  jurusan: varchar("jurusan", { length: 150 }),
  tahunMasuk: integer("tahun_masuk"),
  tahunLulus: integer("tahun_lulus"),
  ijazahUrl: text("ijazah_url"),
  createdAt: timestamp("created_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 5: Riwayat Pekerjaan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiRiwayatPekerjaan = pgTable("pegawai_riwayat_pekerjaan", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull(),
  namaPerusahaan: varchar("nama_perusahaan", { length: 200 }),
  jabatan: varchar("jabatan", { length: 150 }),
  tanggalMulai: date("tanggal_mulai"),
  tanggalSelesai: date("tanggal_selesai"),
  keterangan: text("keterangan"),
  createdAt: timestamp("created_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 6: Riwayat Kesehatan â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiKesehatan = pgTable("pegawai_kesehatan", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id)
    .notNull()
    .unique(),
  golonganDarah: varchar("golongan_darah", { length: 5 }),
  tinggiBadan: integer("tinggi_badan"),
  beratBadan: integer("berat_badan"),
  riwayatPenyakit: text("riwayat_penyakit"),
  alergi: text("alergi"),
  catatanKesehatan: text("catatan_kesehatan"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ PEGAWAI DETAIL â€” Tab 7: Pernyataan Integritas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pegawaiPernyataanIntegritas = pgTable(
  "pegawai_pernyataan_integritas",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .references(() => users.id)
      .notNull()
      .unique(),
    tanggalPernyataan: date("tanggal_pernyataan"),
    fileUrl: text("file_url"),
    statusTandaTangan: boolean("status_tanda_tangan").default(false),
    catatan: text("catatan"),
    createdAt: timestamp("created_at").defaultNow(),
  },
);

// â”€â”€â”€ PEJABAT PENANDATANGAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pejabatPenandatangan = pgTable("pejabat_penandatangan", {
  id: serial("id").primaryKey(),
  userId: text("user_id").references(() => users.id),
  namaJabatan: varchar("nama_jabatan", { length: 200 }).notNull(),
  wilayah: varchar("wilayah", { length: 100 }),
  ttdUrl: text("ttd_url"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// â”€â”€â”€ KODE JENIS SURAT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Master data: mapping jenis_surat (enum) â†’ kode singkat (DE, K, P, dll)
// Admin bisa CRUD; perubahan hanya berlaku untuk nomor surat baru.

export const kodeJenisSurat = pgTable("kode_jenis_surat", {
  id: serial("id").primaryKey(),
  jenisSurat: jenisSuratEnum("jenis_surat").notNull().unique(),
  kode: varchar("kode", { length: 20 }).notNull(),
  keterangan: varchar("keterangan", { length: 200 }),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ NOMOR SURAT COUNTER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// UNIQUE constraint (tahun, bulan) â€” unified counter per bulan, atomic increment

export const nomorSuratCounter = pgTable(
  "nomor_surat_counter",
  {
    id: serial("id").primaryKey(),
    tahun: integer("tahun").notNull(),
    bulan: integer("bulan").notNull(),
    counter: integer("counter").default(0).notNull(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    uniqPeriod: uniqueIndex("nomor_surat_counter_period_uniq").on(
      t.tahun,
      t.bulan,
    ),
  }),
);

// â”€â”€â”€ SURAT KELUAR â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const suratKeluar = pgTable("surat_keluar", {
  id: text("id").primaryKey(),
  nomorSurat: varchar("nomor_surat", { length: 200 }).unique(),
  perihal: text("perihal").notNull(),
  tujuan: varchar("tujuan", { length: 300 }).notNull(),
  tujuanAlamat: text("tujuan_alamat"),
  // BACKDATE: input manual bebas, tanpa validasi range
  tanggalSurat: date("tanggal_surat").notNull(),
  jenisSurat: jenisSuratEnum("jenis_surat").notNull(),
  isiSingkat: text("isi_singkat"),
  status: statusSuratKeluarEnum("status").default("draft"),
  prosesViaSimpeg: boolean("proses_via_simpeg").default(false).notNull(),
  catatSaja: boolean("catat_saja").default(false).notNull(),
  fileDraftUrl: text("file_draft_url"),
  fileFinalUrl: text("file_final_url"),
  lampiranUrl: text("lampiran_url"),
  qrCodeUrl: text("qr_code_url"),
  pejabatId: integer("pejabat_id").references(() => pejabatPenandatangan.id),
  dibuatOleh: text("dibuat_oleh").references(() => users.id),
  divisiId: integer("divisi_id").references(() => divisi.id),
  disetujuiOleh: text("disetujui_oleh").references(() => users.id),
  tanggalDisetujui: timestamp("tanggal_disetujui"),
  catatanReviu: text("catatan_reviu"),
  catatanReviuAt: timestamp("catatan_reviu_at"),
  // SK/MOU fields (merged from separate tables)
  tentang: text("tentang"),
  tanggalBerlaku: date("tanggal_berlaku"),
  tanggalBerakhir: date("tanggal_berakhir"),
  pihakKedua: varchar("pihak_kedua", { length: 200 }),
  pihakKeduaAlamat: text("pihak_kedua_alamat"),
  nilaiKerjasama: text("nilai_kerjasama"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ SURAT MASUK â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const suratMasuk = pgTable("surat_masuk", {
  id: text("id").primaryKey(),
  nomorAgenda: varchar("nomor_agenda", { length: 50 }),
  nomorSuratAsal: varchar("nomor_surat_asal", { length: 200 }),
  perihal: text("perihal").notNull(),
  pengirim: varchar("pengirim", { length: 200 }).notNull(),
  pengirimAlamat: text("pengirim_alamat"),
  // BACKDATE: keduanya input manual, tanpa validasi range
  tanggalSurat: date("tanggal_surat").notNull(),
  tanggalDiterima: date("tanggal_diterima").notNull(),
  jenisSurat: jenisSuratEnum("jenis_surat").notNull(),
  status: statusSuratMasukEnum("status").default("diterima"),
  isiSingkat: text("isi_singkat"),
  fileUrl: text("file_url"),
  dicatatOleh: text("dicatat_oleh").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ DISPOSISI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const disposisi = pgTable("disposisi", {
  id: text("id").primaryKey(),
  suratMasukId: text("surat_masuk_id")
    .references(() => suratMasuk.id)
    .notNull(),
  dariUserId: text("dari_user_id")
    .references(() => users.id)
    .notNull(),
  kepadaUserId: text("kepada_user_id")
    .references(() => users.id)
    .notNull(),
  catatan: text("catatan"),
  instruksi: text("instruksi"),
  batasWaktu: date("batas_waktu"),
  status: statusDisposisiEnum("status").default("belum_dibaca"),
  tanggalDisposisi: timestamp("tanggal_disposisi").defaultNow(),
  tanggalDibaca: timestamp("tanggal_dibaca"),
  tanggalSelesai: timestamp("tanggal_selesai"),
  // Self-reference untuk chain disposisi. Tidak pakai .references() agar tidak circular.
  parentDisposisiId: text("parent_disposisi_id"),
});

// â”€â”€â”€ AUDIT LOG â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  userId: text("user_id").references(() => users.id),
  aksi: varchar("aksi", { length: 100 }),
  entitasType: varchar("entitas_type", { length: 50 }),
  entitasId: varchar("entitas_id", { length: 100 }),
  detail: jsonb("detail"),
  ipAddress: varchar("ip_address", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// â”€â”€â”€ EMAIL PROVIDER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const emailProviderEnum = pgEnum("email_provider", ["mailjet", "brevo"]);

// â”€â”€â”€ SYSTEM SETTINGS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Singleton row â€” aplikasi hanya punya satu baris konfigurasi identitas sistem.

export const systemSettings = pgTable("system_settings", {
  id: serial("id").primaryKey(),
  namaSistem: varchar("nama_sistem", { length: 200 }).notNull().default("ARKA"),
  singkatan: varchar("singkatan", { length: 20 }),
  logoUrl: text("logo_url"),
  faviconUrl: text("favicon_url"),
  financeContactName: varchar("finance_contact_name", { length: 200 }),
  financeWhatsappNumber: varchar("finance_whatsapp_number", { length: 30 }),
  financeEmail: varchar("finance_email", { length: 200 }),
  // Non-secret runtime preferences (admin-editable from UI)
  defaultDisposisiDeadlineDays: integer("default_disposisi_deadline_days")
    .default(7)
    .notNull(),
  notificationEmailEnabled: boolean("notification_email_enabled")
    .default(true)
    .notNull(),
  whatsappBotEnabled: boolean("whatsapp_bot_enabled")
    .default(false)
    .notNull(),
  emailProvider: emailProviderEnum("email_provider").default("mailjet").notNull(),
  prefixOrganisasi: varchar("prefix_organisasi", { length: 80 })
    .notNull()
    .default("IAI-DKIJKT"),
  penugasanPicUserId: text("penugasan_pic_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  tukarJadwalMandatoryCcUserIds: jsonb("tukar_jadwal_mandatory_cc_user_ids")
    .$type<string[]>()
    .default([])
    .notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
  updatedBy: text("updated_by").references(() => users.id),
});

// â”€â”€â”€ NOTIFICATIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const notificationTypeEnum = pgEnum("notification_type", [
  "disposisi_baru",
  "disposisi_deadline",
  "surat_keluar_approval",
  "surat_keluar_revisi",
  "surat_keluar_selesai",
  "surat_masuk_baru",
  "project_invitation",
  "mention",
  "project_update",
  "honorarium_status",
  "cuti_approval",
  "cuti_status",
  "absensi_correction_requested",
  "absensi_correction_status",
  "absensi_reminder",
  "system",
]);

export const notificationEvents = pgTable(
  "notification_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    eventKey: text("event_key").notNull(),
    type: notificationTypeEnum("type").notNull(),
    entityType: varchar("entity_type", { length: 50 }),
    entityId: varchar("entity_id", { length: 100 }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    emailState: varchar("email_state", { length: 20 }),
    emailClaimedAt: timestamp("email_claimed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("notification_events_user_event_key_uidx").on(t.userId, t.eventKey),
    index("notification_events_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .references(() => users.id)
      .notNull(),
    type: notificationTypeEnum("type").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    message: text("message").notNull(),
    entitasType: varchar("entitas_type", { length: 50 }),
    entitasId: varchar("entitas_id", { length: 100 }),
    eventId: text("event_id").references(() => notificationEvents.id, {
      onDelete: "set null",
    }),
    isRead: boolean("is_read").default(false).notNull(),
    isEmailSent: boolean("is_email_sent").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    readAt: timestamp("read_at"),
  },
  (t) => [
    uniqueIndex("notifications_event_id_uidx")
      .on(t.eventId)
      .where(sql`${t.eventId} IS NOT NULL`),
  ],
);

export const notificationPushSettings = pgTable("notification_push_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notificationPushTypePreferences = pgTable(
  "notification_push_type_preferences",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.type] })],
);

export const notificationPushSubscriptions = pgTable(
  "notification_push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    sessionId: text("session_id").notNull(),
    endpoint: text("endpoint"),
    endpointHash: varchar("endpoint_hash", { length: 64 }).notNull(),
    p256dh: text("p256dh"),
    auth: text("auth"),
    vapidKeyId: varchar("vapid_key_id", { length: 64 }).notNull(),
    label: varchar("label", { length: 80 }).default("Perangkat ini").notNull(),
    state: varchar("state", { length: 20 }).default("active").notNull(),
    stateReason: varchar("state_reason", { length: 120 }),
    registeredAt: timestamp("registered_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("notification_push_subscriptions_active_endpoint_hash_uidx")
      .on(t.endpointHash)
      .where(sql`${t.state} = 'active'`),
    index("notification_push_subscriptions_active_user_idx")
      .on(t.userId)
      .where(sql`${t.state} = 'active'`),
  ],
);

export const notificationPushDeliveries = pgTable(
  "notification_push_deliveries",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .references(() => notificationEvents.id, { onDelete: "cascade" })
      .notNull(),
    subscriptionId: text("subscription_id")
      .references(() => notificationPushSubscriptions.id, { onDelete: "cascade" })
      .notNull(),
    state: varchar("state", { length: 24 }).default("pending").notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    claimToken: text("claim_token"),
    lastErrorCode: varchar("last_error_code", { length: 64 }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("notification_push_deliveries_event_sub_uidx").on(
      t.eventId,
      t.subscriptionId,
    ),
    index("notification_push_deliveries_due_queue_idx")
      .on(t.nextAttemptAt, t.id)
      .where(sql`${t.state} IN ('pending', 'retry')`),
    index("notification_push_deliveries_lease_expiry_idx")
      .on(t.leaseUntil, t.id)
      .where(sql`${t.state} IN ('leased', 'sending')`),
  ],
);

export const attendanceNotificationRollouts = pgTable(
  "attendance_notification_rollouts",
  {
    feature: varchar("feature", { length: 64 }).primaryKey(),
    mode: varchar("mode", { length: 16 }).default("off").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
  },
);

export const attendanceNotificationRolloutUsers = pgTable(
  "attendance_notification_rollout_users",
  {
    feature: varchar("feature", { length: 64 })
      .notNull()
      .references(() => attendanceNotificationRollouts.feature, {
        onDelete: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.feature, t.userId] })],
);

// â”€â”€â”€ NOTIFICATION PREFERENCES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Per-user toggle: untuk tiap tipe notifikasi, user bisa enable/disable in-app & email.

export const notificationPreferences = pgTable("notification_preferences", {
  id: serial("id").primaryKey(),
  userId: text("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  // In-app notification toggles
  inAppDisposisiBaru: boolean("in_app_disposisi_baru").default(true).notNull(),
  inAppDisposisiDeadline: boolean("in_app_disposisi_deadline")
    .default(true)
    .notNull(),
  inAppSuratKeluarApproval: boolean("in_app_surat_keluar_approval")
    .default(true)
    .notNull(),
  inAppSuratKeluarRevisi: boolean("in_app_surat_keluar_revisi")
    .default(true)
    .notNull(),
  inAppSuratKeluarSelesai: boolean("in_app_surat_keluar_selesai")
    .default(true)
    .notNull(),
  inAppSuratMasukBaru: boolean("in_app_surat_masuk_baru")
    .default(true)
    .notNull(),
  inAppProjectInvitation: boolean("in_app_project_invitation")
    .default(true)
    .notNull(),
  inAppProjectMention: boolean("in_app_project_mention")
    .default(true)
    .notNull(),
  inAppProjectUpdate: boolean("in_app_project_update")
    .default(true)
    .notNull(),
  inAppHonorariumStatus: boolean("in_app_honorarium_status")
    .default(true)
    .notNull(),
  inAppCutiApproval: boolean("in_app_cuti_approval").default(true).notNull(),
  inAppCutiStatus: boolean("in_app_cuti_status").default(true).notNull(),
  inAppAbsensiCorrectionRequested: boolean(
    "in_app_absensi_correction_requested",
  )
    .default(true)
    .notNull(),
  inAppAbsensiCorrectionStatus: boolean("in_app_absensi_correction_status")
    .default(true)
    .notNull(),
  inAppAbsensiReminder: boolean("in_app_absensi_reminder")
    .default(true)
    .notNull(),
  inAppSystem: boolean("in_app_system").default(true).notNull(),
  // Email notification toggles
  emailDisposisiBaru: boolean("email_disposisi_baru").default(true).notNull(),
  emailDisposisiDeadline: boolean("email_disposisi_deadline")
    .default(true)
    .notNull(),
  emailSuratKeluarApproval: boolean("email_surat_keluar_approval")
    .default(false)
    .notNull(),
  emailSuratKeluarRevisi: boolean("email_surat_keluar_revisi")
    .default(false)
    .notNull(),
  emailSuratKeluarSelesai: boolean("email_surat_keluar_selesai")
    .default(false)
    .notNull(),
  emailSuratMasukBaru: boolean("email_surat_masuk_baru")
    .default(false)
    .notNull(),
  emailProjectInvitation: boolean("email_project_invitation")
    .default(false)
    .notNull(),
  emailProjectMention: boolean("email_project_mention")
    .default(false)
    .notNull(),
  emailProjectUpdate: boolean("email_project_update")
    .default(false)
    .notNull(),
  emailHonorariumStatus: boolean("email_honorarium_status")
    .default(false)
    .notNull(),
  emailCutiApproval: boolean("email_cuti_approval").default(false).notNull(),
  emailCutiStatus: boolean("email_cuti_status").default(false).notNull(),
  emailSystem: boolean("email_system").default(false).notNull(),
  // Reminder threshold (hari sebelum deadline)
  deadlineReminderDays: integer("deadline_reminder_days").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// â”€â”€â”€ CALENDAR EVENTS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const calendarEventTypeEnum = pgEnum("calendar_event_type", [
  "surat_deadline",
  "disposisi_deadline",
  "rapat",
  "reminder",
  "other",
  "ujian",
  "ujian_pengawas",
  "admin_jaga",
]);

export const calendarEvents = pgTable("calendar_events", {
  id: text("id").primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  eventType: calendarEventTypeEnum("event_type").notNull(),
  entitasType: varchar("entitas_type", { length: 50 }),
  entitasId: varchar("entitas_id", { length: 100 }),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  allDay: boolean("all_day").default(false).notNull(),
  userId: text("user_id").references(() => users.id),
  isPublic: boolean("is_public").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// â”€â”€â”€ SERTIFIKAT & KEGIATAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const certificateTemplates = pgTable(
  "certificate_templates",
  {
    id: serial("id").primaryKey(),
    nama: varchar("nama", { length: 200 }).notNull(),
    kategori: kategoriKegiatanEnum("kategori").notNull(),
    imageUrl: text("image_url").notNull(),
    imageWidth: integer("image_width").notNull(),
    imageHeight: integer("image_height").notNull(),
    fieldPositions: jsonb("field_positions")
      .notNull()
      .$type<TemplateFieldMap>()
      .default({}),
    isDefault: boolean("is_default").default(false),
    isActive: boolean("is_active").default(true),
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    kategoriIdx: index("certificate_templates_kategori_idx").on(t.kategori),
  }),
);

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  kodeEvent: varchar("kode_event", { length: 30 }).unique().notNull(),
  namaKegiatan: varchar("nama_kegiatan", { length: 255 }).notNull(),
  kategori: kategoriKegiatanEnum("kategori").default("Workshop").notNull(),
  statusEvent: statusEventEnum("status_event").default("aktif").notNull(),
  tanggalMulai: date("tanggal_mulai").notNull(),
  tanggalSelesai: date("tanggal_selesai").notNull(),
  lokasi: varchar("lokasi", { length: 255 }),
  skp: varchar("skp", { length: 50 }),
  keterangan: text("keterangan"),
  certificateTemplateId: integer("certificate_template_id").references(
    () => certificateTemplates.id,
    { onDelete: "set null" },
  ),
  createdBy: text("created_by").references(() => users.id),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const eventCertificateCounters = pgTable("event_certificate_counters", {
  eventId: integer("event_id")
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  lastCounter: integer("last_counter").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const signatories = pgTable("signatories", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 255 }).notNull(),
  jabatan: varchar("jabatan", { length: 255 }),
  pejabatId: integer("pejabat_id").references(() => pejabatPenandatangan.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const eventSignatories = pgTable(
  "event_signatories",
  {
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    signatoryId: integer("signatory_id")
      .notNull()
      .references(() => signatories.id, { onDelete: "cascade" }),
    urutan: integer("urutan").notNull().default(1),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.eventId, t.signatoryId] }),
  }),
);

export type SemnasProjectSnapshot = {
  isPublished: boolean;
  isRegistrationOpen: boolean;
  format: string | null;
  skpLabel: string | null;
  zoomLink: string | null;
  materialUrl: string | null;
  adminUrl: string;
  publicUrl: string;
  ticketTiers: Array<{
    id: number;
    name: string;
    price: number;
    requiresMemberValidation: boolean;
    quota: number | null;
    soldCount: number;
    attendanceType: string;
  }>;
  metrics: {
    totalRegistered: number;
    confirmedPaid: number;
    checkedIn: number;
    totalRevenue: number;
    sponsorCount: number;
    evaluationCount: number;
  };
};

// Project collaboration workspace: planning, discussion, files, and members.
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: varchar("title", { length: 255 }).notNull(),
    type: projectTypeEnum("type").notNull(),
    description: text("description"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    priceMember: numeric("price_member", { precision: 15, scale: 2 }),
    priceNonMember: numeric("price_non_member", { precision: 15, scale: 2 }),
    tipePelaksanaan: tipePelaksanaanEnum("tipe_pelaksanaan"),
    waktuMulai: varchar("waktu_mulai", { length: 5 }),
    waktuSelesai: varchar("waktu_selesai", { length: 5 }),
    lokasi: varchar("lokasi", { length: 255 }),
    maxPeserta: integer("max_peserta"),
    isWaitlistEnabled: boolean("is_waitlist_enabled").notNull().default(false),
    status: varchar("status", { length: 50 }).notNull().default("not_started"),
    skpMode: varchar("skp_mode", { length: 20 }).notNull().default("auto"),
    skp: numeric("skp", { precision: 5, scale: 2 }),
    halfDaySkp: varchar("half_day_skp", { length: 5 }),
    eventId: integer("event_id").references(() => events.id, {
      onDelete: "set null",
    }),
    kelasUjianId: text("kelas_ujian_id").references(() => kelasUjian.id, {
      onDelete: "set null",
    }),
    pplKegiatanId: integer("ppl_kegiatan_id").references(() => pplKegiatan.id, {
      onDelete: "set null",
    }),
    semnasEventId: integer("semnas_event_id"),
    semnasEventSlug: varchar("semnas_event_slug", { length: 255 }),
    semnasLastSyncedAt: timestamp("semnas_last_synced_at"),
    semnasSnapshot: jsonb("semnas_snapshot").$type<SemnasProjectSnapshot | null>(),
    progress: integer("progress").notNull().default(0),
    isTemplate: boolean("is_template").notNull().default(false),
    templateSourceId: uuid("template_source_id").references((): AnyPgColumn => projects.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    statusIdx: index("projects_status_idx").on(t.status),
    createdByIdx: index("projects_created_by_idx").on(t.createdBy),
    eventIdx: index("projects_event_idx").on(t.eventId),
    kelasUjianIdx: index("projects_kelas_ujian_idx").on(t.kelasUjianId),
    kelasUjianUniq: uniqueIndex("projects_kelas_ujian_unique_idx")
      .on(t.kelasUjianId)
      .where(sql`kelas_ujian_id IS NOT NULL`),
    pplKegiatanIdx: index("projects_ppl_kegiatan_idx").on(t.pplKegiatanId),
    pplKegiatanUniq: uniqueIndex("projects_ppl_kegiatan_unique_idx")
      .on(t.pplKegiatanId)
      .where(sql`ppl_kegiatan_id IS NOT NULL`),
    semnasEventIdx: index("projects_semnas_event_idx").on(t.semnasEventId),
    semnasEventUniq: uniqueIndex("projects_semnas_event_unique_idx")
      .on(t.semnasEventId)
      .where(sql`semnas_event_id IS NOT NULL`),
  }),
);

export const projectLabels = pgTable("project_labels", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  color: varchar("color", { length: 7 }).notNull().default("#6B7280"),
  group: varchar("group", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const projectToLabels = pgTable(
  "project_to_labels",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    labelId: uuid("label_id")
      .notNull()
      .references(() => projectLabels.id, { onDelete: "cascade" }),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.projectId, t.labelId],
      name: "project_to_labels_pk",
    }),
  }),
);

export const projectMembers = pgTable(
  "project_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 50 }).notNull().default("member"),
    addedBy: text("added_by")
      .notNull()
      .references(() => users.id),
    addedAt: timestamp("added_at").defaultNow().notNull(),
  },
  (t) => ({
    unq: uniqueIndex("project_member_unique").on(t.projectId, t.userId),
    projectIdx: index("project_members_project_idx").on(t.projectId),
    userIdx: index("project_members_user_idx").on(t.userId),
  }),
);

export const projectComments = pgTable(
  "project_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    parentId: uuid("parent_id").references(
      (): AnyPgColumn => projectComments.id,
      { onDelete: "cascade" },
    ),
    content: text("content").notNull(),
    isInternal: boolean("is_internal").default(false),
    isEdited: boolean("is_edited").default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_comments_project_idx").on(t.projectId),
    parentIdx: index("project_comments_parent_idx").on(t.parentId),
  }),
);

export const projectCommentMentions = pgTable(
  "project_comment_mentions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => projectComments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    isRead: boolean("is_read").default(false),
  },
  (t) => ({
    unq: uniqueIndex("mention_unique").on(t.commentId, t.userId),
  }),
);

export const projectFiles = pgTable(
  "project_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    commentId: uuid("comment_id").references(() => projectComments.id, {
      onDelete: "set null",
    }),
    fileName: varchar("file_name", { length: 500 }).notNull(),
    fileUrl: varchar("file_url", { length: 1000 }).notNull(),
    storageKey: varchar("storage_key", { length: 1000 }),
    fileSize: integer("file_size").notNull(),
    mimeType: varchar("mime_type", { length: 255 }).notNull(),
    category: varchar("category", { length: 50 }).default("lainnya").notNull(),
    uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_files_project_idx").on(t.projectId),
    commentIdx: index("project_files_comment_idx").on(t.commentId),
  }),
);

export const projectActivityLog = pgTable(
  "project_activity_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    action: varchar("action", { length: 100 }).notNull(),
    description: text("description"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_activity_project_idx").on(t.projectId),
    createdAtIdx: index("project_activity_created_at_idx").on(t.createdAt),
  }),
);

export const projectMilestones = pgTable(
  "project_milestones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    targetDate: date("target_date"),
    isCompleted: boolean("is_completed").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_milestones_project_idx").on(t.projectId),
  }),
);

export const projectNotes = pgTable(
  "project_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    content: text("content"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_notes_project_idx").on(t.projectId),
  }),
);

export const projectTasks = pgTable(
  "project_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    assigneeId: text("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: projectTaskStatusEnum("status").notNull().default("todo"),
    dueDate: date("due_date"),
    milestoneId: uuid("milestone_id").references(() => projectMilestones.id, {
      onDelete: "set null",
    }),
    relatedEntityType: varchar("related_entity_type", { length: 50 }),
    relatedEntityId: varchar("related_entity_id", { length: 100 }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_tasks_project_idx").on(t.projectId),
    assigneeIdx: index("project_tasks_assignee_idx").on(t.assigneeId),
    statusIdx: index("project_tasks_status_idx").on(t.status),
    milestoneIdx: index("project_tasks_milestone_idx").on(t.milestoneId),
  }),
);

export const projectSpeakers = pgTable(
  "project_speakers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    nama: varchar("nama", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }),
    topik: varchar("topik", { length: 255 }),
    durasiMenit: integer("durasi_menit"),
    skp: numeric("skp", { precision: 5, scale: 2 }),
    isExternal: boolean("is_external").notNull().default(false),
    semnasSpeakerId: integer("semnas_speaker_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_speakers_project_idx").on(t.projectId),
    userIdx: index("project_speakers_user_idx").on(t.userId),
    semnasSpeakerIdx: index("project_speakers_semnas_speaker_idx").on(
      t.projectId,
      t.semnasSpeakerId,
    ),
  }),
);

export const semnasWebhookLogs = pgTable(
  "semnas_webhook_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    deliveryId: varchar("delivery_id", { length: 120 }).notNull().unique(),
    eventType: varchar("event_type", { length: 50 }).notNull(),
    semnasEventId: integer("semnas_event_id").notNull(),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    status: varchar("status", { length: 30 }).notNull(),
    errorMessage: text("error_message"),
    payload: jsonb("payload"),
    receivedAt: timestamp("received_at").defaultNow().notNull(),
  },
  (t) => ({
    eventIdx: index("semnas_webhook_logs_event_idx").on(t.semnasEventId),
    projectIdx: index("semnas_webhook_logs_project_idx").on(t.projectId),
    receivedAtIdx: index("semnas_webhook_logs_received_at_idx").on(t.receivedAt),
  }),
);

export const projectBudgetItems = pgTable(
  "project_budget_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kategori: varchar("kategori", { length: 100 }).notNull(),
    deskripsi: text(),
    jumlahRencana: numeric("jumlah_rencana", {
      precision: 15,
      scale: 2,
    }).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_budget_items_project_idx").on(t.projectId),
    kategoriIdx: index("project_budget_items_kategori_idx").on(t.kategori),
  }),
);

export const projectExpenses = pgTable(
  "project_expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kategori: varchar("kategori", { length: 100 }).notNull(),
    jumlah: numeric("jumlah", { precision: 15, scale: 2 }).notNull(),
    tanggal: date("tanggal").notNull(),
    keterangan: text(),
    buktiUrl: varchar("bukti_url", { length: 1000 }),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_expenses_project_idx").on(t.projectId),
    kategoriIdx: index("project_expenses_kategori_idx").on(t.kategori),
    tanggalIdx: index("project_expenses_tanggal_idx").on(t.tanggal),
  }),
);

export const projectTimesheets = pgTable(
  "project_timesheets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    startTime: timestamp("start_time").notNull(),
    endTime: timestamp("end_time"),
    durationMinutes: integer("duration_minutes"),
    description: text(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    projectIdx: index("project_timesheets_project_idx").on(t.projectId),
    userIdx: index("project_timesheets_user_idx").on(t.userId),
    activeTimerIdx: index("project_timesheets_active_timer_idx").on(
      t.projectId,
      t.userId,
      t.endTime,
    ),
  }),
);

export const participants = pgTable(
  "participants",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    noSertifikat: varchar("no_sertifikat", { length: 100 }).notNull(),
    nama: varchar("nama", { length: 255 }).notNull(),
    role: varchar("role", { length: 50 }).default("Peserta").notNull(),
    email: varchar("email", { length: 150 }),
    emailSentAt: timestamp("email_sent_at"),
    statusPeserta: statusPesertaEnum("status_peserta")
      .default("aktif")
      .notNull(),
    revokedAt: timestamp("revoked_at"),
    revokedBy: text("revoked_by").references(() => users.id),
    revokeReason: text("revoke_reason"),
    deletedAt: timestamp("deleted_at"),
    lastPdfHash: varchar("last_pdf_hash", { length: 64 }),
    lastPdfGeneratedAt: timestamp("last_pdf_generated_at"),
    replacesParticipantId: integer("replaces_participant_id"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    eventIdIdx: index("participants_event_id_idx").on(t.eventId),
    statusIdx: index("participants_status_idx").on(t.statusPeserta),
    replacesIdx: index("participants_replaces_idx").on(t.replacesParticipantId),
  }),
);

export const participantRevisions = pgTable(
  "participant_revisions",
  {
    id: serial("id").primaryKey(),
    participantId: integer("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    changedBy: text("changed_by").references(() => users.id),
    changeType: varchar("change_type", { length: 30 }).notNull(), // create, update, revoke, reactivate, soft_delete, restore, reissue
    before: jsonb("before"),
    after: jsonb("after"),
    note: text("note"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    participantIdx: index("participant_revisions_participant_idx").on(
      t.participantId,
    ),
  }),
);

// â”€â”€â”€ JADWAL UJIAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// Nilai lookup (program, tipe, mode) dikelola admin dari UI â€” tidak pakai enum
export const jadwalUjianConfig = pgTable(
  "jadwal_ujian_config",
  {
    id: text("id").primaryKey(),
    jenis: varchar("jenis", { length: 20 }).notNull(), // "program" | "tipe" | "mode"
    nilai: varchar("nilai", { length: 100 }).notNull(),
    urutan: integer("urutan").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_config_jenis_nilai").on(t.jenis, t.nilai)],
);

export const pengawas = pgTable(
  "pengawas",
  {
    id: text("id").primaryKey(),
    nama: varchar("nama", { length: 200 }).notNull(),
    catatan: text("catatan"),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_pengawas_user").on(t.userId)],
);

export const kelasUjian = pgTable("kelas_ujian", {
  id: text("id").primaryKey(),
  namaKelas: varchar("nama_kelas", { length: 200 }).notNull(),
  program: varchar("program", { length: 100 }).notNull(),
  tipe: varchar("tipe", { length: 100 }).notNull(),
  mode: varchar("mode", { length: 50 }).notNull(),
  lokasi: varchar("lokasi", { length: 300 }),
  catatan: text("catatan"),
  kelasPelatihanId: text("kelas_pelatihan_id").references(
    () => kelasPelatihan.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const materiUjian = pgTable("materi_ujian", {
  id: text("id").primaryKey(),
  nama: varchar("nama", { length: 200 }).notNull(),
  program: varchar("program", { length: 100 }).notNull(),
  urutan: integer("urutan").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const jadwalUjian = pgTable(
  "jadwal_ujian",
  {
    id: text("id").primaryKey(),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasUjian.id, { onDelete: "cascade" }),
    classSessionId: text("class_session_id").references(
      () => classSessions.id,
      { onDelete: "set null" },
    ),
    mataPelajaran: text("mata_pelajaran").array().notNull(),
    tanggalUjian: date("tanggal_ujian").notNull(),
    jamMulai: varchar("jam_mulai", { length: 5 }).notNull(),
    jamSelesai: varchar("jam_selesai", { length: 5 }).notNull(),
    catatan: text("catatan"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_jadwal_ujian_class_session").on(t.classSessionId),
  ],
);

export const penugasanPengawas = pgTable(
  "penugasan_pengawas",
  {
    id: text("id").primaryKey(),
    ujianId: text("ujian_id")
      .notNull()
      .references(() => jadwalUjian.id, { onDelete: "cascade" }),
    pengawasId: text("pengawas_id")
      .notNull()
      .references(() => pengawas.id, { onDelete: "cascade" }),
    konflik: boolean("konflik").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_ujian_pengawas").on(t.ujianId, t.pengawasId)],
);

export const adminJaga = pgTable(
  "admin_jaga",
  {
    id: text("id").primaryKey(),
    ujianId: text("ujian_id")
      .notNull()
      .references(() => jadwalUjian.id, { onDelete: "cascade" }),
    pengawasId: text("pengawas_id")
      .notNull()
      .references(() => pengawas.id, { onDelete: "cascade" }),
    catatan: text("catatan"),
    konflik: boolean("konflik").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_admin_jaga_ujian_pengawas").on(t.ujianId, t.pengawasId),
  ],
);

export const jadwalAdminJaga = pgTable("jadwal_admin_jaga", {
  id: text("id").primaryKey(),
  kelasId: text("kelas_id")
    .notNull()
    .references(() => kelasUjian.id, { onDelete: "cascade" }),
  tanggal: date("tanggal").notNull(),
  jamMulai: varchar("jam_mulai", { length: 5 }).default("17:15").notNull(),
  jamSelesai: varchar("jam_selesai", { length: 5 }).default("21:30").notNull(),
  materi: varchar("materi", { length: 300 }).notNull(),
  pengawasId: text("pengawas_id")
    .notNull()
    .references(() => pengawas.id, { onDelete: "cascade" }),
  catatan: text("catatan"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type AnnouncementAudience = {
  all: boolean;
  roles: Array<"admin" | "staff" | "pejabat" | "viewer">;
  divisiIds: number[];
};

export type AnnouncementAttachment = {
  fileName: string;
  url: string;
  contentType?: string;
  size?: number;
};

export type AnnouncementLinkedSchedule = {
  kelasIds: string[];
  includePengawas: boolean;
  includeAdminJaga: boolean;
};

export const announcements = pgTable("announcements", {
  id: text("id").primaryKey(),
  title: varchar("title", { length: 220 }).notNull(),
  description: text("description").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  audience: jsonb("audience").$type<AnnouncementAudience>().notNull(),
  attachments: jsonb("attachments")
    .$type<AnnouncementAttachment[]>()
    .notNull()
    .default([]),
  linkedSchedule: jsonb("linked_schedule")
    .$type<AnnouncementLinkedSchedule | null>()
    .default(null),
  isPinned: boolean("is_pinned").default(false).notNull(),
  requiresAck: boolean("requires_ack").default(false).notNull(),
  status: text("status", { enum: ["draft", "published"] })
    .default("published")
    .notNull(),
  createdBy: text("created_by")
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const announcementReads = pgTable(
  "announcement_reads",
  {
    announcementId: text("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at").defaultNow().notNull(),
    acknowledgedAt: timestamp("acknowledged_at"),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.announcementId, t.userId],
      name: "announcement_reads_pk",
    }),
    announcementIdx: index("announcement_reads_announcement_idx").on(
      t.announcementId,
    ),
    userIdx: index("announcement_reads_user_idx").on(t.userId),
  }),
);

// â”€â”€â”€ USER INVITATIONS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Fase 2 â€” Invitation lifecycle: invite â†’ aktivasi â†’ login.
// Token dikirim via email, berlaku 24 jam. Setelah user set password, usedAt diisi.

export const userInvitationStatusEnum = pgEnum("user_invitation_status", [
  "pending",
  "accepted",
  "expired",
  "cancelled",
]);

export const userInvitations = pgTable(
  "user_invitations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    email: varchar("email", { length: 150 }).notNull(),
    noHp: varchar("no_hp", { length: 30 }),
    deliveryChannel: varchar("delivery_channel", { length: 20 })
      .default("whatsapp")
      .notNull(),
    namaLengkap: varchar("nama_lengkap", { length: 200 }).notNull(),
    role: roleEnum("role").default("staff").notNull(),
    roleId: integer("role_id").references(() => roles.id),
    divisiId: integer("divisi_id").references(() => divisi.id),
    jabatan: varchar("jabatan", { length: 150 }),
    token: text("token").notNull().unique(),
    status: userInvitationStatusEnum("status").default("pending").notNull(),
    expiredAt: timestamp("expired_at").notNull(),
    usedAt: timestamp("used_at"),
    invitedBy: text("invited_by")
      .references(() => users.id)
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    emailIdx: index("user_invitations_email_idx").on(t.email),
    tokenIdx: index("user_invitations_token_idx").on(t.token),
    statusIdx: index("user_invitations_status_idx").on(t.status),
  }),
);

// â”€â”€â”€ INVOICE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Nomor invoice = nomor surat (dialokasikan via allocateNomorSurat, kodeJenis dari kode_jenis_surat)

export const statusInvoiceEnum = pgEnum("status_invoice", [
  "draft",
  "terbit",
  "dibatalkan",
]);

export const invoices = pgTable(
  "invoices",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    nomorSurat: varchar("nomor_surat", { length: 200 }).unique(),
    tanggalInvoice: date("tanggal_invoice").notNull(),
    perihal: varchar("perihal", { length: 300 }).notNull(),
    kepada: varchar("kepada", { length: 300 }).notNull(),
    kepadaAlamat: text("kepada_alamat"),
    items: jsonb("items").notNull(), // [{deskripsi, kuantitas, satuan, hargaSatuan, total}]
    subtotal: numeric("subtotal", { precision: 14, scale: 2 }).notNull(),
    pajakPersen: numeric("pajak_persen", { precision: 5, scale: 2 }).default("0"),
    pajakAmount: numeric("pajak_amount", { precision: 14, scale: 2 }).default("0"),
    total: numeric("total", { precision: 14, scale: 2 }).notNull(),
    catatan: text("catatan"),
    status: statusInvoiceEnum("status").default("draft"),
    fileUrl: text("file_url"),
    dibuatOleh: text("dibuat_oleh").references(() => users.id),
    pejabatId: integer("pejabat_id").references(() => pejabatPenandatangan.id),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("inv_status_idx").on(t.status),
    index("inv_tanggal_idx").on(t.tanggalInvoice),
    index("inv_project_idx").on(t.projectId),
  ],
);

// â”€â”€â”€ KUITANSI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Penomoran berdiri sendiri, terpisah dari sistem nomor surat.

export const kuitansiCounter = pgTable(
  "kuitansi_counter",
  {
    id: serial("id").primaryKey(),
    tahun: integer("tahun").notNull(),
    bulan: integer("bulan").notNull(),
    counter: integer("counter").default(0).notNull(),
    prefix: varchar("prefix", { length: 80 }).default("KWT"),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    uniqPeriod: uniqueIndex("kuitansi_counter_period_uniq").on(
      t.tahun,
      t.bulan,
    ),
  }),
);

export const statusKuitansiEnum = pgEnum("status_kuitansi", [
  "draft",
  "terbit",
  "dibatalkan",
]);

export const kuitansi = pgTable(
  "kuitansi",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    nomorKuitansi: varchar("nomor_kuitansi", { length: 200 }).unique(),
    tanggalKuitansi: date("tanggal_kuitansi").notNull(),
    diterimaDari: varchar("diterima_dari", { length: 300 }).notNull(),
    uraian: text("uraian").notNull(),
    jumlah: numeric("jumlah", { precision: 14, scale: 2 }).notNull(),
    terbilang: text("terbilang"),
    untukPembayaran: varchar("untuk_pembayaran", { length: 300 }).notNull(),
    catatan: text("catatan"),
    status: statusKuitansiEnum("status").default("draft"),
    fileUrl: text("file_url"),
    dibuatOleh: text("dibuat_oleh").references(() => users.id),
    pejabatId: integer("pejabat_id").references(() => pejabatPenandatangan.id),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => [
    index("kwt_status_idx").on(t.status),
    index("kwt_tanggal_idx").on(t.tanggalKuitansi),
    index("kwt_project_idx").on(t.projectId),
  ],
);

// â”€â”€â”€ TYPE EXPORTS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Divisi = typeof divisi.$inferSelect;
export type RoleRow = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;
export type RoleCapability = typeof roleCapabilities.$inferSelect;
export type NewRoleCapability = typeof roleCapabilities.$inferInsert;
export type SuratKeluar = typeof suratKeluar.$inferSelect;
export type NewSuratKeluar = typeof suratKeluar.$inferInsert;
export type SuratMasuk = typeof suratMasuk.$inferSelect;
export type NewSuratMasuk = typeof suratMasuk.$inferInsert;
export type Disposisi = typeof disposisi.$inferSelect;
export type NewDisposisi = typeof disposisi.$inferInsert;
export type NomorSuratCounter = typeof nomorSuratCounter.$inferSelect;
export type KodeJenisSurat = typeof kodeJenisSurat.$inferSelect;
export type NewKodeJenisSurat = typeof kodeJenisSurat.$inferInsert;
export type AuditLog = typeof auditLog.$inferSelect;
export type SystemSettings = typeof systemSettings.$inferSelect;
export type NotificationEvent = typeof notificationEvents.$inferSelect;
export type NewNotificationEvent = typeof notificationEvents.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type NotificationPushSetting = typeof notificationPushSettings.$inferSelect;
export type NotificationPushTypePreference =
  typeof notificationPushTypePreferences.$inferSelect;
export type NotificationPushSubscription =
  typeof notificationPushSubscriptions.$inferSelect;
export type NotificationPushDelivery = typeof notificationPushDeliveries.$inferSelect;
export type AttendanceNotificationRollout =
  typeof attendanceNotificationRollouts.$inferSelect;
export type AttendanceNotificationRolloutUser =
  typeof attendanceNotificationRolloutUsers.$inferSelect;
export type CalendarEvent = typeof calendarEvents.$inferSelect;
export type NewCalendarEvent = typeof calendarEvents.$inferInsert;
export type NotificationPreferences =
  typeof notificationPreferences.$inferSelect;
export type NewNotificationPreferences =
  typeof notificationPreferences.$inferInsert;
export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type CertificateTemplate = typeof certificateTemplates.$inferSelect;
export type NewCertificateTemplate = typeof certificateTemplates.$inferInsert;
export type EventCertificateCounter =
  typeof eventCertificateCounters.$inferSelect;
export type NewEventCertificateCounter =
  typeof eventCertificateCounters.$inferInsert;
export type Signatory = typeof signatories.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type ProjectLabel = typeof projectLabels.$inferSelect;
export type NewProjectLabel = typeof projectLabels.$inferInsert;
export type ProjectMember = typeof projectMembers.$inferSelect;
export type NewProjectMember = typeof projectMembers.$inferInsert;
export type ProjectComment = typeof projectComments.$inferSelect;
export type NewProjectComment = typeof projectComments.$inferInsert;
export type ProjectFile = typeof projectFiles.$inferSelect;
export type NewProjectFile = typeof projectFiles.$inferInsert;
export type ProjectActivityLog = typeof projectActivityLog.$inferSelect;
export type NewProjectActivityLog = typeof projectActivityLog.$inferInsert;
export type ProjectTask = typeof projectTasks.$inferSelect;
export type NewProjectTask = typeof projectTasks.$inferInsert;
export type ProjectMilestone = typeof projectMilestones.$inferSelect;
export type NewProjectMilestone = typeof projectMilestones.$inferInsert;
export type ProjectNote = typeof projectNotes.$inferSelect;
export type NewProjectNote = typeof projectNotes.$inferInsert;
export type ProjectSpeaker = typeof projectSpeakers.$inferSelect;
export type NewProjectSpeaker = typeof projectSpeakers.$inferInsert;
export type ProjectBudgetItem = typeof projectBudgetItems.$inferSelect;
export type NewProjectBudgetItem = typeof projectBudgetItems.$inferInsert;
export type ProjectExpense = typeof projectExpenses.$inferSelect;
export type NewProjectExpense = typeof projectExpenses.$inferInsert;
export type ProjectTimesheet = typeof projectTimesheets.$inferSelect;
export type NewProjectTimesheet = typeof projectTimesheets.$inferInsert;
export type NewSignatory = typeof signatories.$inferInsert;
export type EventSignatory = typeof eventSignatories.$inferSelect;
export type NewEventSignatory = typeof eventSignatories.$inferInsert;
export type Participant = typeof participants.$inferSelect;
export type NewParticipant = typeof participants.$inferInsert;
export type Pengawas = typeof pengawas.$inferSelect;
export type NewPengawas = typeof pengawas.$inferInsert;
export type MateriUjian = typeof materiUjian.$inferSelect;
export type NewMateriUjian = typeof materiUjian.$inferInsert;
export type KelasUjian = typeof kelasUjian.$inferSelect;
export type NewKelasUjian = typeof kelasUjian.$inferInsert;
export type JadwalUjian = typeof jadwalUjian.$inferSelect;
export type NewJadwalUjian = typeof jadwalUjian.$inferInsert;
export type PenugasanPengawas = typeof penugasanPengawas.$inferSelect;
export type NewPenugasanPengawas = typeof penugasanPengawas.$inferInsert;
export type JadwalUjianConfig = typeof jadwalUjianConfig.$inferSelect;
export type NewJadwalUjianConfig = typeof jadwalUjianConfig.$inferInsert;
export type AdminJaga = typeof adminJaga.$inferSelect;
export type NewAdminJaga = typeof adminJaga.$inferInsert;
export type JadwalAdminJaga = typeof jadwalAdminJaga.$inferSelect;
export type NewJadwalAdminJaga = typeof jadwalAdminJaga.$inferInsert;
export type Announcement = typeof announcements.$inferSelect;
export type NewAnnouncement = typeof announcements.$inferInsert;
export type AnnouncementRead = typeof announcementReads.$inferSelect;
export type NewAnnouncementRead = typeof announcementReads.$inferInsert;
export type UserInvitation = typeof userInvitations.$inferSelect;
export type NewUserInvitation = typeof userInvitations.$inferInsert;

// â”€â”€â”€ PENOMORAN SERTIFIKAT (Certificate Hub) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Sub-modul terpisah dari modul sertifikat kegiatan/event.
// Fokus: penomoran batch formal (Brevet AB, Brevet C, BFA, dll.)
// dengan sistem serial counter global yang berkesinambungan antar batch.

export const certificatePrograms = pgTable("certificate_programs", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 200 }).notNull().unique(),
  code: varchar("code", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const certificateClassTypes = pgTable("certificate_class_types", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 200 }).notNull(),
  code: varchar("code", { length: 2 }).notNull().unique(), // "01", "02", "03"
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Singleton config â€” hanya 1 baris: { key: 'last_serial_number', value: '0' }
export const certificateSerialConfig = pgTable("certificate_serial_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const certificateBatchStatusEnum = pgEnum("certificate_batch_status", [
  "active",
  "revised",
  "cancelled",
]);

export const certificateBatches = pgTable(
  "certificate_batches",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => certificatePrograms.id),
    classTypeId: text("class_type_id")
      .notNull()
      .references(() => certificateClassTypes.id),
    kelasId: text("kelas_id").references(() => kelasPelatihan.id),
    angkatan: integer("angkatan").notNull(), // contoh: 223
    quantityRequested: integer("quantity_requested").notNull(),
    firstCertificateNumber: varchar("first_certificate_number", {
      length: 50,
    }).notNull(),
    lastCertificateNumber: varchar("last_certificate_number", {
      length: 50,
    }).notNull(),
    status: certificateBatchStatusEnum("status").default("active").notNull(),
    notes: text("notes"),
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("cert_batches_program_idx").on(t.programId),
    index("cert_batches_angkatan_idx").on(t.angkatan),
    index("cert_batches_status_idx").on(t.status),
  ],
);

export const certificateItemStatusEnum = pgEnum("certificate_item_status", [
  "active",
  "cancelled",
]);

export const certificateItems = pgTable(
  "certificate_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => certificateBatches.id, { onDelete: "cascade" }),
    fullNumber: varchar("full_number", { length: 50 }).notNull().unique(), // "22301.3386"
    angkatan: integer("angkatan").notNull(),
    classTypeCode: varchar("class_type_code", { length: 2 }).notNull(),
    serialNumber: integer("serial_number").notNull(),
    status: certificateItemStatusEnum("status").default("active").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("cert_items_batch_idx").on(t.batchId),
    index("cert_items_serial_idx").on(t.serialNumber),
    index("cert_items_status_idx").on(t.status),
  ],
);

// â”€â”€â”€ JADWAL OTOMATIS BREVET â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// Enum untuk status sesi kelas (Phase 3)
export const classSessionStatusEnum = pgEnum("class_session_status", [
  "scheduled",
  "cancelled",
  "makeup",
  "completed",
]);

export const programs = pgTable("programs", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  code: varchar("code", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  financeContactName: varchar("finance_contact_name", { length: 200 }),
  financeWhatsappNumber: varchar("finance_whatsapp_number", { length: 30 }),
  totalSessions: integer("total_sessions").notNull(),
  totalMeetings: integer("total_meetings").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Tipe kelas yang tersedia: weekend_pagi, weekend_siang, weekday_selasa_kamis, weekday_senin_rabu_jumat
export const classTypes = pgTable("class_types", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull(),
  activeDays: varchar("active_days", { length: 100 }).notNull(), // "Sat,Sun" | "Tue,Thu" | "Mon,Wed,Fri"
  slot1Start: varchar("slot1_start", { length: 5 }).notNull(),
  slot1End: varchar("slot1_end", { length: 5 }).notNull(),
  slot2Start: varchar("slot2_start", { length: 5 }).notNull(),
  slot2End: varchar("slot2_end", { length: 5 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Template kurikulum per program (seed data)
export const curriculumTemplate = pgTable(
  "curriculum_template",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    sessionNumber: integer("session_number").notNull(),
    materiBlock: varchar("materi_block", { length: 100 }).notNull(),
    materiName: varchar("materi_name", { length: 200 }).notNull(),
    slot: integer("slot").notNull(), // 1 atau 2
  },
  (t) => [index("ct_program_session").on(t.programId, t.sessionNumber)],
);

// Definisi titik ujian per program
export const curriculumExamPoints = pgTable(
  "curriculum_exam_points",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    afterSessionNumber: integer("after_session_number").notNull(),
    isMixedDay: boolean("is_mixed_day").default(false).notNull(),
    examSlotCount: integer("exam_slot_count").notNull(), // 1 atau 2
    examSubjects: text("exam_subjects").array().notNull(),
    hasExam: boolean("has_exam").default(true).notNull(),
  },
  (t) => [index("cep_program_session").on(t.programId, t.afterSessionNumber)],
);

// Libur nasional
export const nationalHolidays = pgTable(
  "national_holidays",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    date: date("date").notNull(),
    name: varchar("name", { length: 200 }).notNull(),
    year: integer("year").notNull(),
  },
  (t) => [
    uniqueIndex("uniq_holiday_date").on(t.date),
    index("holiday_year_idx").on(t.year),
  ],
);

// Kelas pelatihan (bukan kelas ujian dari jadwal_ujian module)
export const kelasPelatihan = pgTable("kelas_pelatihan", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  namaKelas: varchar("nama_kelas", { length: 200 }).notNull(),
  programId: text("program_id")
    .notNull()
    .references(() => programs.id),
  classTypeId: text("class_type_id")
    .notNull()
    .references(() => classTypes.id),
  mode: varchar("mode", { length: 10 }).notNull().default("offline"), // offline | online
  angkatan: integer("angkatan"),
  certificateClassCode: varchar("certificate_class_code", { length: 2 }),
  source: varchar("source", { length: 20 }).default("system").notNull(),
  certificateNotes: text("certificate_notes"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  lokasi: varchar("lokasi", { length: 300 }),
  financeContactNameOverride: varchar("finance_contact_name_override", {
    length: 200,
  }),
  financeWhatsappNumberOverride: varchar("finance_whatsapp_number_override", {
    length: 30,
  }),
  status: varchar("status", { length: 20 }).default("active").notNull(), // active | completed | cancelled
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Tanggal eksklusi per kelas
export const classExcludedDates = pgTable(
  "class_excluded_dates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    reason: varchar("reason", { length: 200 }),
  },
  (t) => [uniqueIndex("uniq_kelas_excluded_date").on(t.kelasId, t.date)],
);

// Sesi kelas yang di-generate
export const classSessions = pgTable(
  "class_sessions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id, { onDelete: "cascade" }),
    sessionNumber: integer("session_number"), // null untuk hari ujian
    isExamDay: boolean("is_exam_day").default(false).notNull(),
    examSubjects: text("exam_subjects").array(),
    scheduledDate: date("scheduled_date").notNull(),
    timeSlotStart: varchar("time_slot_start", { length: 5 }).notNull(),
    timeSlotEnd: varchar("time_slot_end", { length: 5 }).notNull(),
    materiName: varchar("materi_name", { length: 200 }),
    status: classSessionStatusEnum("status").default("scheduled").notNull(),
    // Phase 3: Force Majeure fields
    cancelledAt: timestamp("cancelled_at"),
    cancelledBy: text("cancelled_by").references(() => users.id),
    cancellationReason: varchar("cancellation_reason", { length: 300 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("cs_kelas_date").on(t.kelasId, t.scheduledDate),
    index("cs_status_idx").on(t.status),
  ],
);

// Sesi makeup (pengganti) - Phase 3
export const makeupSessions = pgTable(
  "makeup_sessions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    originalSessionId: text("original_session_id")
      .notNull()
      .references(() => classSessions.id, { onDelete: "cascade" }),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id, { onDelete: "cascade" }),
    // Data dari sesi asli (untuk referensi)
    sessionNumber: integer("session_number"),
    isExamDay: boolean("is_exam_day").default(false).notNull(),
    examSubjects: text("exam_subjects").array(),
    materiName: varchar("materi_name", { length: 200 }),
    // Tanggal dan waktu makeup
    scheduledDate: date("scheduled_date").notNull(),
    timeSlotStart: varchar("time_slot_start", { length: 5 }).notNull(),
    timeSlotEnd: varchar("time_slot_end", { length: 5 }).notNull(),
    status: classSessionStatusEnum("status").default("scheduled").notNull(),
    // Tracking
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("ms_kelas_date").on(t.kelasId, t.scheduledDate),
    index("ms_original_session").on(t.originalSessionId),
    index("ms_status_idx").on(t.status),
  ],
);

// â”€â”€â”€ INSTRUKTUR (Phase 2) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const instructors = pgTable("instructors", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 200 }).notNull(),
  email: varchar("email", { length: 150 }),
  phone: varchar("phone", { length: 30 }),
  teachingModePreference: varchar("teaching_mode_preference", { length: 16 })
    .default("both")
    .notNull(), // 'online' | 'offline' | 'both'
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Keahlian per instruktur (many-to-many)
export const instructorExpertise = pgTable(
  "instructor_expertise",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    instructorId: text("instructor_id")
      .notNull()
      .references(() => instructors.id, { onDelete: "cascade" }),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    materiBlock: varchar("materi_block", { length: 100 }).notNull(),
    level: varchar("level", { length: 20 }).default("middle").notNull(),
  },
  (t) => [
    uniqueIndex("uniq_instructor_expertise").on(
      t.instructorId,
      t.programId,
      t.materiBlock,
    ),
    index("ie_program_block").on(t.programId, t.materiBlock),
  ],
);

// Ketidaktersediaan instruktur
export const instructorUnavailability = pgTable(
  "instructor_unavailability",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    instructorId: text("instructor_id")
      .notNull()
      .references(() => instructors.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    reason: varchar("reason", { length: 200 }),
  },
  (t) => [
    uniqueIndex("uniq_instructor_unavail").on(t.instructorId, t.date),
    index("iu_date_idx").on(t.date),
  ],
);

// Assignment instruktur per sesi
export const sessionAssignments = pgTable(
  "session_assignments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sessionId: text("session_id")
      .notNull()
      .references(() => classSessions.id, { onDelete: "cascade" }),
    plannedInstructorId: text("planned_instructor_id")
      .notNull()
      .references(() => instructors.id),
    actualInstructorId: text("actual_instructor_id").references(
      () => instructors.id,
    ),
    substitutionReason: varchar("substitution_reason", { length: 300 }),
    availabilityStatus: varchar("availability_status", { length: 30 })
      .default("pending_wa_confirmation")
      .notNull(),
    availabilityCheckedAt: timestamp("availability_checked_at"),
    availabilityNote: varchar("availability_note", { length: 300 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_session_instructor").on(
      t.sessionId,
      t.plannedInstructorId,
    ),
    index("sa_instructor_idx").on(t.plannedInstructorId),
    index("sa_actual_instructor_idx").on(t.actualInstructorId),
  ],
);

// Rate honorarium instruktur per program & materi block (Phase 4)
export const instructorRates = pgTable(
  "instructor_rates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    instructorId: text("instructor_id")
      .notNull()
      .references(() => instructors.id, { onDelete: "cascade" }),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    materiBlock: varchar("materi_block", { length: 100 }).notNull(),
    mode: varchar("mode", { length: 10 }).notNull().default("offline"), // offline | online
    rateAmount: numeric("rate_amount", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_instructor_rate").on(
      t.instructorId,
      t.programId,
      t.materiBlock,
      t.mode,
    ),
    index("ir_instructor_idx").on(t.instructorId),
    index("ir_program_idx").on(t.programId),
  ],
);

// Master tarif honorarium standar (program + level + mode + periode berlaku)
export const honorariumRateRules = pgTable(
  "honorarium_rate_rules",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    level: varchar("level", { length: 20 }).notNull(), // basic | middle | senior
    mode: varchar("mode", { length: 10 }).notNull(), // online | offline
    honorPerSession: numeric("honor_per_session", {
      precision: 12,
      scale: 2,
    }).notNull(),
    transportAmount: numeric("transport_amount", {
      precision: 12,
      scale: 2,
    }).notNull(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    locationScope: varchar("location_scope", { length: 200 })
      .default("")
      .notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    notes: varchar("notes", { length: 300 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_honorarium_rate_rule").on(
      t.programId,
      t.level,
      t.mode,
      t.effectiveFrom,
      t.locationScope,
    ),
    index("hrr_program_idx").on(t.programId),
    index("hrr_effective_idx").on(t.effectiveFrom, t.effectiveTo),
    index("hrr_active_idx").on(t.isActive),
  ],
);

// Batch honorarium internal (workflow operasional -> supervisor -> keuangan)
export const honorariumBatches = pgTable(
  "honorarium_batches",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    documentNumber: varchar("document_number", { length: 80 })
      .notNull()
      .unique(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    status: varchar("status", { length: 40 }).default("draft").notNull(),
    generatedBy: text("generated_by").references(() => users.id),
    submittedBy: text("submitted_by").references(() => users.id),
    approvedBy: text("approved_by").references(() => users.id),
    paidBy: text("paid_by").references(() => users.id),
    lockedBy: text("locked_by").references(() => users.id),
    returnedBy: text("returned_by").references(() => users.id),
    submittedAt: timestamp("submitted_at"),
    approvedAt: timestamp("approved_at"),
    paidAt: timestamp("paid_at"),
    lockedAt: timestamp("locked_at"),
    returnedAt: timestamp("returned_at"),
    returnedReason: text("returned_reason"),
    internalNotes: text("internal_notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("hb_period_idx").on(t.periodStart, t.periodEnd),
    index("hb_status_idx").on(t.status),
  ],
);

// Detail honorarium per sesi (snapshot immutable per batch)
export const honorariumItems = pgTable(
  "honorarium_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => honorariumBatches.id, { onDelete: "cascade" }),
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => sessionAssignments.id),
    sessionId: text("session_id")
      .notNull()
      .references(() => classSessions.id),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id),
    scheduledDate: date("scheduled_date").notNull(),
    paidInstructorId: text("paid_instructor_id")
      .notNull()
      .references(() => instructors.id),
    paidInstructorName: varchar("paid_instructor_name", {
      length: 200,
    }).notNull(),
    source: varchar("source", { length: 20 }).notNull(), // planned | actual
    materiBlock: varchar("materi_block", { length: 100 }).notNull(),
    expertiseLevelSnapshot: varchar("expertise_level_snapshot", { length: 20 })
      .default("middle")
      .notNull(),
    rateSnapshot: numeric("rate_snapshot", {
      precision: 12,
      scale: 2,
    }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_honorarium_assignment_once").on(t.assignmentId),
    uniqueIndex("uniq_honorarium_batch_assignment").on(
      t.batchId,
      t.assignmentId,
    ),
    index("hi_batch_idx").on(t.batchId),
    index("hi_instructor_idx").on(t.paidInstructorId),
    index("hi_date_idx").on(t.scheduledDate),
  ],
);

// Potongan/pajak per instruktur dalam batch honorarium
export const honorariumDeductions = pgTable(
  "honorarium_deductions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => honorariumBatches.id, { onDelete: "cascade" }),
    instructorId: text("instructor_id")
      .notNull()
      .references(() => instructors.id),
    deductionType: varchar("deduction_type", { length: 40 }).notNull(), // pph21, pph23, other
    description: varchar("description", { length: 200 }).notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("hd_batch_idx").on(t.batchId),
    index("hd_instructor_idx").on(t.instructorId),
  ],
);

// Audit log perubahan honorarium
export const honorariumAuditLogs = pgTable(
  "honorarium_audit_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => honorariumBatches.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => users.id),
    action: varchar("action", { length: 60 }).notNull(),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("hal_batch_idx").on(t.batchId),
    index("hal_action_idx").on(t.action),
  ],
);

// Bukti pembayaran transfer per batch honorarium
export const honorariumPaymentProofs = pgTable(
  "honorarium_payment_proofs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => honorariumBatches.id, { onDelete: "cascade" }),
    fileName: varchar("file_name", { length: 500 }).notNull(),
    fileUrl: varchar("file_url", { length: 1000 }).notNull(),
    storageKey: varchar("storage_key", { length: 1000 }),
    fileSize: integer("file_size").notNull(),
    mimeType: varchar("mime_type", { length: 255 }).notNull(),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => users.id),
    uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  },
  (t) => [
    index("hpp_batch_idx").on(t.batchId),
    index("hpp_uploaded_at_idx").on(t.uploadedAt),
  ],
);

// Pembayaran honorarium: per batch atau per instruktur/transfer
export const honorariumPayments = pgTable(
  "honorarium_payments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    batchId: text("batch_id")
      .notNull()
      .references(() => honorariumBatches.id, { onDelete: "cascade" }),
    instructorId: text("instructor_id").references(() => instructors.id, {
      onDelete: "set null",
    }),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    paymentReference: varchar("payment_reference", { length: 200 }).notNull(),
    paidDate: date("paid_date").notNull(),
    proofId: text("proof_id").references(() => honorariumPaymentProofs.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("hp_batch_idx").on(t.batchId),
    index("hp_instructor_idx").on(t.instructorId),
  ],
);

// Rekening bank instruktur untuk instruksi transfer
export const instructorBankAccounts = pgTable(
  "instructor_bank_accounts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    instructorId: text("instructor_id")
      .notNull()
      .references(() => instructors.id, { onDelete: "cascade" }),
    bankName: varchar("bank_name", { length: 150 }).notNull(),
    accountNumber: varchar("account_number", { length: 50 }).notNull(),
    accountHolder: varchar("account_holder", { length: 200 }).notNull(),
    isPrimary: boolean("is_primary").default(false).notNull(),
    notes: text("notes"),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("iba_instructor_idx").on(t.instructorId),
    uniqueIndex("uniq_instructor_primary_bank")
      .on(t.instructorId)
      .where(sql`${t.isPrimary} = true`),
  ],
);

// Template pesan WhatsApp operasional (jadwal/honorarium)
export const whatsappMessageTemplates = pgTable(
  "whatsapp_message_templates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    templateKey: varchar("template_key", { length: 80 }).notNull().unique(),
    templateName: varchar("template_name", { length: 200 }).notNull(),
    description: varchar("description", { length: 300 }),
    content: text("content").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    updatedBy: text("updated_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("wmt_active_idx").on(t.isActive)],
);

// Riwayat draft/kirim pesan WhatsApp per kelas
export const whatsappMessageLogs = pgTable(
  "whatsapp_message_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => classSessions.id, {
      onDelete: "set null",
    }),
    assignmentId: text("assignment_id").references(() => sessionAssignments.id, {
      onDelete: "set null",
    }),
    templateKey: varchar("template_key", { length: 80 }).notNull(),
    recipientRole: varchar("recipient_role", { length: 40 }).notNull(), // instructor | finance
    recipientName: varchar("recipient_name", { length: 200 }),
    recipientWhatsappNumber: varchar("recipient_whatsapp_number", { length: 30 }),
    messageContent: text("message_content").notNull(),
    metadata: jsonb("metadata"),
    sentBy: text("sent_by").references(() => users.id),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [
    index("wml_kelas_sent_idx").on(t.kelasId, t.sentAt),
    index("wml_template_idx").on(t.templateKey),
    index("wml_role_idx").on(t.recipientRole),
  ],
);

// â”€â”€â”€ TABEL PESERTA KELAS (Peserta & Nilai â€” Program Pelatihan) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// 1. Enrollment peserta per kelas pelatihan + cached status
export const pesertaKelas = pgTable(
  "peserta_kelas",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kelasId: text("kelas_id")
      .notNull()
      .references(() => kelasPelatihan.id, { onDelete: "cascade" }),
    nama: varchar("nama", { length: 200 }).notNull(),
    nomorPeserta: varchar("nomor_peserta", { length: 50 }),
    email: varchar("email", { length: 150 }),
    telepon: varchar("telepon", { length: 30 }),
    catatan: text("catatan"),
    statusEnrollment: varchar("status_enrollment", { length: 20 })
      .default("aktif")
      .notNull(),
    statusAkhir: varchar("status_akhir", { length: 30 }),
    alasanStatus: varchar("alasan_status", { length: 50 }),
    statusComputedAt: timestamp("status_computed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("pk_kelas_idx").on(t.kelasId),
    index("pk_status_akhir_idx").on(t.statusAkhir),
  ],
);

// 2. Absensi kehadiran pelatihan per sesi per peserta
export const absensiPelatihan = pgTable(
  "absensi_pelatihan",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    pesertaId: text("peserta_id")
      .notNull()
      .references(() => pesertaKelas.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => classSessions.id, { onDelete: "cascade" }),
    hadir: boolean("hadir").notNull(),
    catatan: text("catatan"),
    inputBy: text("input_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_absensi_peserta_session").on(t.pesertaId, t.sessionId),
    index("absensi_pelatihan_peserta_idx").on(t.pesertaId),
  ],
);

// 3. Absensi kehadiran ujian per jadwal ujian per peserta
export const absensiUjian = pgTable(
  "absensi_ujian",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    pesertaId: text("peserta_id")
      .notNull()
      .references(() => pesertaKelas.id, { onDelete: "cascade" }),
    jadwalUjianId: text("jadwal_ujian_id")
      .notNull()
      .references(() => jadwalUjian.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 20 }).notNull().default("hadir"),
    catatan: text("catatan"),
    inputBy: text("input_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_absensi_ujian_peserta").on(t.pesertaId, t.jadwalUjianId),
    index("absensi_ujian_peserta_idx").on(t.pesertaId),
  ],
);

// 4. Nilai ujian per mata pelajaran per peserta
export const nilaiUjian = pgTable(
  "nilai_ujian",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    pesertaId: text("peserta_id")
      .notNull()
      .references(() => pesertaKelas.id, { onDelete: "cascade" }),
    jadwalUjianId: text("jadwal_ujian_id")
      .notNull()
      .references(() => jadwalUjian.id, { onDelete: "cascade" }),
    mataPelajaran: varchar("mata_pelajaran", { length: 100 }).notNull(),
    nilai: varchar("nilai", { length: 2 }).notNull(),
    isPerbaikan: boolean("is_perbaikan").default(false).notNull(),
    perbaikanDariId: text("perbaikan_dari_id"),
    inputBy: text("input_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_nilai_peserta_ujian_mapel").on(
      t.pesertaId,
      t.jadwalUjianId,
      t.mataPelajaran,
      t.isPerbaikan,
    ),
    index("nilai_ujian_peserta_idx").on(t.pesertaId),
    index("nilai_ujian_jadwal_idx").on(t.jadwalUjianId),
  ],
);

// 5. Ujian susulan peserta
export const ujianSusulanPeserta = pgTable(
  "ujian_susulan_peserta",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    pesertaId: text("peserta_id")
      .notNull()
      .references(() => pesertaKelas.id, { onDelete: "cascade" }),
    jadwalUjianOriginalId: text("jadwal_ujian_original_id")
      .notNull()
      .references(() => jadwalUjian.id),
    tanggalUsulan: date("tanggal_usulan"),
    tanggalDisepakati: date("tanggal_disepakati"),
    jamMulai: varchar("jam_mulai", { length: 5 }),
    jamSelesai: varchar("jam_selesai", { length: 5 }),
    status: varchar("status", { length: 20 }).default("pending").notNull(),
    alasanPermohonan: text("alasan_permohonan"),
    catatanAdmin: text("catatan_admin"),
    approvedBy: text("approved_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("usp_peserta_idx").on(t.pesertaId),
    index("usp_original_jadwal_idx").on(t.jadwalUjianOriginalId),
    index("usp_status_idx").on(t.status),
  ],
);

// â”€â”€â”€ TYPE EXPORTS (Peserta & Nilai) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PesertaKelas = typeof pesertaKelas.$inferSelect;
export type NewPesertaKelas = typeof pesertaKelas.$inferInsert;
export type AbsensiPelatihan = typeof absensiPelatihan.$inferSelect;
export type NewAbsensiPelatihan = typeof absensiPelatihan.$inferInsert;
export type AbsensiUjian = typeof absensiUjian.$inferSelect;
export type NewAbsensiUjian = typeof absensiUjian.$inferInsert;
export type NilaiUjian = typeof nilaiUjian.$inferSelect;
export type NewNilaiUjian = typeof nilaiUjian.$inferInsert;
export type UjianSusulanPeserta = typeof ujianSusulanPeserta.$inferSelect;
export type NewUjianSusulanPeserta = typeof ujianSusulanPeserta.$inferInsert;

// â”€â”€â”€ TYPE EXPORTS (Jadwal Otomatis Brevet) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type Program = typeof programs.$inferSelect;
export type NewProgram = typeof programs.$inferInsert;
export type ClassType = typeof classTypes.$inferSelect;
export type NewClassType = typeof classTypes.$inferInsert;
export type CurriculumTemplate = typeof curriculumTemplate.$inferSelect;
export type NewCurriculumTemplate = typeof curriculumTemplate.$inferInsert;
export type CurriculumExamPoint = typeof curriculumExamPoints.$inferSelect;
export type NewCurriculumExamPoint = typeof curriculumExamPoints.$inferInsert;
export type NationalHoliday = typeof nationalHolidays.$inferSelect;
export type NewNationalHoliday = typeof nationalHolidays.$inferInsert;
export type KelasPelatihan = typeof kelasPelatihan.$inferSelect;
export type NewKelasPelatihan = typeof kelasPelatihan.$inferInsert;
export type ClassExcludedDate = typeof classExcludedDates.$inferSelect;
export type NewClassExcludedDate = typeof classExcludedDates.$inferInsert;
export type ClassSession = typeof classSessions.$inferSelect;
export type NewClassSession = typeof classSessions.$inferInsert;
export type MakeupSession = typeof makeupSessions.$inferSelect;
export type NewMakeupSession = typeof makeupSessions.$inferInsert;
export type Instructor = typeof instructors.$inferSelect;
export type NewInstructor = typeof instructors.$inferInsert;
export type InstructorExpertise = typeof instructorExpertise.$inferSelect;
export type NewInstructorExpertise = typeof instructorExpertise.$inferInsert;
export type InstructorUnavailability =
  typeof instructorUnavailability.$inferSelect;
export type NewInstructorUnavailability =
  typeof instructorUnavailability.$inferInsert;
export type SessionAssignment = typeof sessionAssignments.$inferSelect;
export type NewSessionAssignment = typeof sessionAssignments.$inferInsert;
export type InstructorRate = typeof instructorRates.$inferSelect;
export type NewInstructorRate = typeof instructorRates.$inferInsert;
export type HonorariumRateRule = typeof honorariumRateRules.$inferSelect;
export type NewHonorariumRateRule = typeof honorariumRateRules.$inferInsert;
export type HonorariumBatch = typeof honorariumBatches.$inferSelect;
export type NewHonorariumBatch = typeof honorariumBatches.$inferInsert;
export type HonorariumItem = typeof honorariumItems.$inferSelect;
export type NewHonorariumItem = typeof honorariumItems.$inferInsert;
export type HonorariumDeduction = typeof honorariumDeductions.$inferSelect;
export type NewHonorariumDeduction = typeof honorariumDeductions.$inferInsert;
export type HonorariumAuditLog = typeof honorariumAuditLogs.$inferSelect;
export type NewHonorariumAuditLog = typeof honorariumAuditLogs.$inferInsert;
export type WhatsappMessageTemplate = typeof whatsappMessageTemplates.$inferSelect;
export type NewWhatsappMessageTemplate = typeof whatsappMessageTemplates.$inferInsert;
export type WhatsappMessageLog = typeof whatsappMessageLogs.$inferSelect;
export type NewWhatsappMessageLog = typeof whatsappMessageLogs.$inferInsert;

// â”€â”€â”€ DINGTALK INTEGRATION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const statusAbsensiEnum = pgEnum("status_absensi", [
  "hadir",
  "terlambat",
  "alpha",
  "cuti",
  "dinas_luar",
  "izin",
  "sakit",
]);

export const sumberAbsensiEnum = pgEnum("sumber_absensi", ["dingtalk", "manual", "arka"]);

export const modeKerjaAbsensiEnum = pgEnum("mode_kerja_absensi", [
  "wfo",
  "wfh",
  "dinas_luar",
]);

export const statusLemburEnum = pgEnum("status_lembur", [
  "diajukan",
  "disetujui",
  "ditolak",
  "dibatalkan",
]);

export const jenisPenugasanEnum = pgEnum("jenis_penugasan", [
  "pengawas_ujian",
  "admin_jaga",
  "lainnya",
]);

export const statusPenugasanEnum = pgEnum("status_penugasan", [
  "menunggu_pic",
  "perlu_koreksi",
  "menunggu_hrd",
  "direkap",
  "dibatalkan",
]);

export type PenugasanRiwayatItem = {
  waktu: string;
  aktorId: string;
  aktorNama: string;
  aksi:
    | "diajukan"
    | "dikoreksi_ulang"
    | "minta_koreksi"
    | "diteruskan_hrd"
    | "direkap_hrd"
    | "dibatalkan"
    | "pic_dialihkan";
  catatan?: string | null;
};

export const jenisCutiEnum = pgEnum("jenis_cuti", [
  "tahunan",
  "kompensasi",
  "sakit",
  "melahirkan",
  "menikah",
  "kematian",
  "lainnya",
]);

export const statusCutiEnum = pgEnum("status_cuti", [
  "draft",
  "diajukan",
  "disetujui",
  "ditolak",
  "dibatalkan",
]);

export const statusCutiApprovalStepEnum = pgEnum("status_cuti_approval_step", [
  "menunggu",
  "disetujui",
  "ditolak",
  "dibatalkan",
]);

export const statusDingtalkSyncEnum = pgEnum("status_dingtalk_sync", [
  "success",
  "partial",
  "failed",
]);

export const absensiKaryawan = pgTable(
  "absensi_karyawan",
  {
    id: text("id").primaryKey(),
    // nullable â€” null berarti user belum punya akun ARKA (hanya DingTalk)
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    // diisi saat userId null (user DingTalk tanpa akun ARKA)
    dingtalkUserId: text("dingtalk_user_id"),
    dingtalkNama: varchar("dingtalk_nama", { length: 200 }),
    tanggal: date("tanggal").notNull(),
    jamMasuk: timestamp("jam_masuk", { withTimezone: true }),
    jamPulang: timestamp("jam_pulang", { withTimezone: true }),
    status: statusAbsensiEnum("status").notNull().default("hadir"),
    keterlambatanMenit: integer("keterlambatan_menit").default(0),
    sumber: sumberAbsensiEnum("sumber").notNull().default("dingtalk"),
    modeKerja: modeKerjaAbsensiEnum("mode_kerja").notNull().default("wfo"),
    latMasuk: doublePrecision("lat_masuk"),
    lngMasuk: doublePrecision("lng_masuk"),
    jarakMasukMeter: integer("jarak_masuk_meter"),
    latPulang: doublePrecision("lat_pulang"),
    lngPulang: doublePrecision("lng_pulang"),
    jarakPulangMeter: integer("jarak_pulang_meter"),
    dingtalkRecordId: text("dingtalk_record_id"),
    catatan: text("catatan"),
    attendanceSnapshotId: text("attendance_snapshot_id").references(
      (): AnyPgColumn => attendanceDaySnapshots.id,
      { onDelete: "restrict" },
    ),
    // C2: referensi Penugasan untuk absensi di luar jadwal. Pembatalan atau
    // penghapusan Penugasan tidak menghapus fakta absensi.
    penugasanId: text("penugasan_id").references(
      (): AnyPgColumn => pengajuanPenugasan.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    idxPenugasanId: index("idx_absensi_penugasan_id")
      .on(t.penugasanId)
      .where(sql`penugasan_id IS NOT NULL`),
    // Partial unique index: untuk record yang ter-link ke ARKA user
    uniqArkaAbsensi: uniqueIndex("uniq_absensi_arka_user")
      .on(t.userId, t.tanggal, t.sumber)
      .where(sql`user_id IS NOT NULL`),
    // Partial unique index: untuk record DingTalk-only (belum ada akun ARKA)
    uniqDtkAbsensi: uniqueIndex("uniq_absensi_dtk_user")
      .on(t.dingtalkUserId, t.tanggal, t.sumber)
      .where(sql`user_id IS NULL`),
    idxTanggal: index("idx_absensi_tanggal").on(t.tanggal),
    idxUserId: index("idx_absensi_user_id").on(t.userId),
    idxDtkUserId: index("idx_absensi_dtk_user_id").on(t.dingtalkUserId),
  }),
);

export const pengajuanCuti = pgTable(
  "pengajuan_cuti",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jenisCuti: jenisCutiEnum("jenis_cuti").notNull(),
    tanggalMulai: date("tanggal_mulai").notNull(),
    tanggalSelesai: date("tanggal_selesai").notNull(),
    jumlahHari: integer("jumlah_hari").notNull(),
    effectiveWorkDates: jsonb("effective_work_dates").$type<string[]>(),
    alasan: text("alasan"),
    status: statusCutiEnum("status").notNull().default("draft"),
    approvalCode: varchar("approval_code", { length: 20 }),
    dingtalkProcessId: text("dingtalk_process_id"),
    dingtalkFormCode: text("dingtalk_form_code"),
    approvedBy: text("approved_by").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedReason: text("rejected_reason"),
    lampiranUrl: text("lampiran_url"),
    lampiranNama: varchar("lampiran_nama", { length: 255 }),
    delegasiUserId: text("delegasi_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    delegasiCatatan: text("delegasi_catatan"),
    ccUserIds: jsonb("cc_user_ids").$type<string[]>().default([]).notNull(),
    currentStep: integer("current_step").notNull().default(1),
    totalSteps: integer("total_steps").notNull().default(1),
    cancelledBy: text("cancelled_by").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledReason: text("cancelled_reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    idxCutiUserId: index("idx_cuti_user_id").on(t.userId),
    idxCutiStatus: index("idx_cuti_status").on(t.status),
    idxCutiTanggal: index("idx_cuti_tanggal").on(t.tanggalMulai, t.tanggalSelesai),
    idxCutiDelegasi: index("idx_cuti_delegasi_user_id").on(t.delegasiUserId),
  }),
);

// Separate non-quota absence reports; dates are immutable after submission.
export const absenceReports = pgTable("absence_reports", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  kind: text("kind").$type<"sakit" | "izin">().notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  workDates: jsonb("work_dates").$type<string[]>().notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  evidenceRequired: boolean("evidence_required").notNull().default(false),
  evidenceUrl: text("evidence_url"),
  evidenceName: text("evidence_name"),
  actualReturnDate: date("actual_return_date"),
  evidenceDueDate: date("evidence_due_date"),
  reviewedBy: text("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  byUser: index("idx_absence_reports_user_dates").on(t.userId, t.startDate, t.endDate),
  byStatus: index("idx_absence_reports_status").on(t.status),
  validKind: check("absence_reports_kind_check", sql`${t.kind} in ('sakit','izin')`),
  validStatus: check("absence_reports_status_check", sql`${t.status} in ('pending','approved','rejected')`),
  validRange: check("absence_reports_range_check", sql`${t.startDate} <= ${t.endDate}`),
}));

export const cutiApprovalSteps = pgTable(
  "cuti_approval_steps",
  {
    id: serial("id").primaryKey(),
    pengajuanCutiId: text("pengajuan_cuti_id")
      .notNull()
      .references(() => pengajuanCuti.id, { onDelete: "cascade" }),
    stepOrder: integer("step_order").notNull(),
    stepLabel: varchar("step_label", { length: 100 }).notNull(),
    approverId: text("approver_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: statusCutiApprovalStepEnum("status").notNull().default("menunggu"),
    catatan: text("catatan"),
    actedAt: timestamp("acted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    uniqStepOrder: uniqueIndex("uniq_cuti_approval_step_order").on(
      t.pengajuanCutiId,
      t.stepOrder,
    ),
    idxApproverStatus: index("idx_cuti_approval_step_approver_status").on(
      t.approverId,
      t.status,
    ),
  }),
);

export const dingtalkConfig = pgTable("dingtalk_config", {
  id: serial("id").primaryKey(),
  appKey: text("app_key").notNull(),
  appSecret: text("app_secret").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  syncIntervalMenit: integer("sync_interval_menit").notNull().default(60),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastSyncStatus: statusDingtalkSyncEnum("last_sync_status"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// â”€â”€â”€ KONFIGURASI ABSENSI MANDIRI (PWA GPS & SHIFT) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const absensiConfig = pgTable("absensi_config", {
  id: serial("id").primaryKey(),
  namaLokasi: varchar("nama_lokasi", { length: 150 })
    .notNull()
    .default("Kantor IAI Wilayah DKI Jakarta"),
  officeLat: doublePrecision("office_lat").notNull().default(-6.2088),
  officeLng: doublePrecision("office_lng").notNull().default(106.8456),
  radiusMeter: integer("radius_meter").notNull().default(150),
  wajibGpsWfo: boolean("wajib_gps_wfo").notNull().default(true),
  weekdayJamMasuk: varchar("weekday_jam_masuk", { length: 5 })
    .notNull()
    .default("09:00"),
  weekdayJamPulang: varchar("weekday_jam_pulang", { length: 5 })
    .notNull()
    .default("18:00"),
  weekendJamMasuk: varchar("weekend_jam_masuk", { length: 5 })
    .notNull()
    .default("09:00"),
  weekendJamPulang: varchar("weekend_jam_pulang", { length: 5 })
    .notNull()
    .default("17:00"),
  toleransiTerlambatMenit: integer("toleransi_terlambat_menit")
    .notNull()
    .default(0),
  updatedBy: text("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const absensiLocations = pgTable("absensi_locations", {
  id: serial("id").primaryKey(),
  namaLokasi: varchar("nama_lokasi", { length: 150 }).notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  radiusMeter: integer("radius_meter").notNull().default(150),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// â”€â”€â”€ ATTENDANCE MANAGEMENT (FASE 2 â€” SHIFT, GROUP, ROSTER, LIBUR, SNAPSHOT) â”€

export type AttendanceMode = "wfo" | "wfh" | "dinas_luar";
export type AttendanceScheduleType = "fixed" | "roster";
export type AttendanceScheduleState =
  | "scheduled"
  | "off"
  | "holiday"
  | "unresolved_roster"
  | "legacy";

export interface AttendanceSnapshotLocation {
  locationId: number;
  label: string;
  lat: number;
  lng: number;
  radiusMeter: number;
}

export interface AttendanceDaySnapshotPayload {
  version: 1;
  workDate: string;
  state: AttendanceScheduleState;
  groupId: string | null;
  groupCode: string | null;
  groupName: string | null;
  scheduleType: AttendanceScheduleType | null;
  shiftCode: string | null;
  shiftName: string | null;
  startTime: string | null;
  endTime: string | null;
  endDayOffset: 0 | 1 | null;
  lateToleranceMinutes: number;
  allowedModes: AttendanceMode[];
  requireWfoGps: boolean;
  respectNationalHoliday: boolean;
  respectCollectiveLeave: boolean;
  locations: AttendanceSnapshotLocation[];
  holidayLabel: string | null;
  holidaySource:
    | "national_holiday"
    | "cuti_bersama"
    | "group_off"
    | "working_override"
    | null;
  freezeAt: string | null;
}

export const attendanceShifts = pgTable("attendance_shifts", {
  id: text("id").primaryKey(),
  code: varchar("code", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 150 }).notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdBy: text("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const attendanceShiftVersions = pgTable(
  "attendance_shift_versions",
  {
    id: text("id").primaryKey(),
    shiftId: text("shift_id")
      .notNull()
      .references(() => attendanceShifts.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    endDayOffset: integer("end_day_offset").notNull().default(0),
    lateToleranceMinutes: integer("late_tolerance_minutes")
      .notNull()
      .default(0),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_shift_versions_shift_version_uidx").on(
      t.shiftId,
      t.version,
    ),
  ],
);

export const attendanceGroups = pgTable("attendance_groups", {
  id: text("id").primaryKey(),
  code: varchar("code", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 150 }).notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdBy: text("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const attendanceGroupVersions = pgTable(
  "attendance_group_versions",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => attendanceGroups.id, { onDelete: "restrict" }),
    effectiveFrom: date("effective_from").notNull(),
    state: varchar("state", { length: 16 }).notNull().default("draft"),
    scheduleType: varchar("schedule_type", { length: 16 })
      .notNull()
      .default("fixed"),
    allowedModes: jsonb("allowed_modes")
      .$type<AttendanceMode[]>()
      .notNull()
      .default(["wfo", "wfh", "dinas_luar"]),
    requireWfoGps: boolean("require_wfo_gps").notNull().default(true),
    respectNationalHoliday: boolean("respect_national_holiday")
      .notNull()
      .default(true),
    respectCollectiveLeave: boolean("respect_collective_leave")
      .notNull()
      .default(true),
    correctionApproverUserId: text("correction_approver_user_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check(
      "attendance_group_versions_state_chk",
      sql`${t.state} IN ('draft', 'published', 'superseded')`,
    ),
    uniqueIndex("attendance_group_versions_published_group_date_uidx")
      .on(t.groupId, t.effectiveFrom)
      .where(sql`${t.state} = 'published'`),
    index("attendance_group_versions_group_effective_idx").on(
      t.groupId,
      t.effectiveFrom,
    ),
  ],
);

export const attendanceGroupMemberships = pgTable(
  "attendance_group_memberships",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => attendanceGroups.id, { onDelete: "restrict" }),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("attendance_group_memberships_user_effective_idx").on(
      t.userId,
      t.effectiveFrom,
    ),
    index("attendance_group_memberships_group_idx").on(t.groupId),
  ],
);

export const attendanceGroupLocations = pgTable(
  "attendance_group_locations",
  {
    groupVersionId: text("group_version_id")
      .notNull()
      .references(() => attendanceGroupVersions.id, { onDelete: "cascade" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => absensiLocations.id, { onDelete: "restrict" }),
    label: varchar("label", { length: 150 }).notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    radiusMeter: integer("radius_meter").notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupVersionId, t.locationId] })],
);

export const attendanceFixedWeekdays = pgTable(
  "attendance_fixed_weekdays",
  {
    groupVersionId: text("group_version_id")
      .notNull()
      .references(() => attendanceGroupVersions.id, { onDelete: "cascade" }),
    isoWeekday: integer("iso_weekday").notNull(), // 1=Senin .. 7=Minggu
    shiftVersionId: text("shift_version_id").references(
      () => attendanceShiftVersions.id,
      { onDelete: "restrict" },
    ),
  },
  (t) => [primaryKey({ columns: [t.groupVersionId, t.isoWeekday] })],
);

export const attendanceRosterDays = pgTable(
  "attendance_roster_days",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => attendanceGroups.id, { onDelete: "restrict" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    shiftVersionId: text("shift_version_id").references(
      () => attendanceShiftVersions.id,
      { onDelete: "restrict" },
    ),
    state: varchar("state", { length: 16 }).notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_roster_days_published_uidx")
      .on(t.groupId, t.userId, t.workDate)
      .where(sql`${t.state} = 'published'`),
    uniqueIndex("attendance_roster_days_draft_uidx")
      .on(t.groupId, t.userId, t.workDate)
      .where(sql`${t.state} = 'draft'`),
    index("attendance_roster_days_group_date_user_idx").on(
      t.groupId,
      t.workDate,
      t.userId,
    ),
  ],
);

export const attendanceGroupHolidays = pgTable(
  "attendance_group_holidays",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => attendanceGroups.id, { onDelete: "restrict" }),
    workDate: date("work_date").notNull(),
    kind: varchar("kind", { length: 24 }).notNull(), // 'off' | 'working_override'
    label: varchar("label", { length: 200 }).notNull(),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.workDate] })],
);

export const attendanceHolidaySourceHistory = pgTable(
  "attendance_holiday_source_history",
  {
    id: text("id").primaryKey(),
    source: varchar("source", { length: 24 }).notNull(), // 'national_holiday' | 'cuti_bersama'
    workDate: date("work_date").notNull(),
    operation: varchar("operation", { length: 16 }).notNull(), // 'upsert' | 'delete'
    label: varchar("label", { length: 200 }),
    changedBy: text("changed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    changedAt: timestamp("changed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("attendance_holiday_source_history_lookup_idx").on(
      t.source,
      t.workDate,
      t.changedAt,
      t.id,
    ),
  ],
);

export const attendanceScheduleOverrides = pgTable(
  "attendance_schedule_overrides",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    workDate: date("work_date").notNull(),
    kind: varchar("kind", { length: 4 }).$type<"work" | "off">().notNull(),
    shiftVersionId: text("shift_version_id").references(
      () => attendanceShiftVersions.id,
      { onDelete: "restrict" },
    ),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.workDate] }),
    index("attendance_schedule_overrides_date_user_idx").on(t.workDate, t.userId),
    check(
      "attendance_schedule_overrides_kind_shift_check",
      sql`(${t.kind} = 'work' AND ${t.shiftVersionId} IS NOT NULL) OR (${t.kind} = 'off' AND ${t.shiftVersionId} IS NULL)`,
    ),
  ],
);

export const attendanceDaySnapshots = pgTable(
  "attendance_day_snapshots",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    workDate: date("work_date").notNull(),
    groupMembershipId: text("group_membership_id").references(
      () => attendanceGroupMemberships.id,
      { onDelete: "restrict" },
    ),
    groupVersionId: text("group_version_id").references(
      () => attendanceGroupVersions.id,
      { onDelete: "restrict" },
    ),
    shiftVersionId: text("shift_version_id").references(
      () => attendanceShiftVersions.id,
      { onDelete: "restrict" },
    ),
    state: varchar("state", { length: 24 }).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    snapshot: jsonb("snapshot").$type<AttendanceDaySnapshotPayload>().notNull(),
    checkoutExpectedAt: timestamp("checkout_expected_at", { withTimezone: true }),
    checkoutFinalizedAt: timestamp("checkout_finalized_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_day_snapshots_user_work_date_uidx").on(
      t.userId,
      t.workDate,
    ),
    check(
      "attendance_day_snapshots_checkout_finalization_check",
      sql`${t.checkoutExpectedAt} IS NULL OR ${t.checkoutFinalizedAt} IS NOT NULL`,
    ),
  ],
);

export type AttendanceShift = typeof attendanceShifts.$inferSelect;
export type AttendanceShiftVersion = typeof attendanceShiftVersions.$inferSelect;
export type AttendanceGroup = typeof attendanceGroups.$inferSelect;
export type AttendanceGroupVersion = typeof attendanceGroupVersions.$inferSelect;
export type AttendanceGroupMembership =
  typeof attendanceGroupMemberships.$inferSelect;
export type AttendanceGroupLocation =
  typeof attendanceGroupLocations.$inferSelect;
export type AttendanceFixedWeekday =
  typeof attendanceFixedWeekdays.$inferSelect;
export type AttendanceRosterDay = typeof attendanceRosterDays.$inferSelect;
export type AttendanceGroupHoliday =
  typeof attendanceGroupHolidays.$inferSelect;
export type AttendanceHolidaySourceHistory =
  typeof attendanceHolidaySourceHistory.$inferSelect;
export type AttendanceDaySnapshot =
  typeof attendanceDaySnapshots.$inferSelect;

// ─── ATTENDANCE CORRECTION (F3) ──────────────────────────────────────────────

export const attendanceCorrectionStatusEnum = pgEnum(
  "attendance_correction_status",
  ["diajukan", "disetujui", "ditolak", "dibatalkan"],
);

export const attendanceCorrectionActionEnum = pgEnum(
  "attendance_correction_action",
  ["submit", "approve", "reject", "cancel", "reassign"],
);

export const attendanceCorrectionSideEnum = pgEnum("attendance_correction_side", [
  "in",
  "out",
]);

export const attendanceCorrectionRequests = pgTable(
  "attendance_correction_requests",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    snapshotId: text("snapshot_id").references(() => attendanceDaySnapshots.id, {
      onDelete: "restrict",
    }),
    assignedApproverId: text("assigned_approver_id").references(() => users.id, {
      onDelete: "set null",
    }),
    state: attendanceCorrectionStatusEnum("state").notNull().default("diajukan"),
    clientRequestId: text("client_request_id").notNull(),
    requestHash: text("request_hash").notNull(),
    proposedInAt: timestamp("proposed_in_at", { withTimezone: true }),
    proposedOutAt: timestamp("proposed_out_at", { withTimezone: true }),
    baseValues: jsonb("base_values").$type<Record<string, unknown>>().notNull().default({}),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("attendance_correction_client_req_uidx").on(
      t.userId,
      t.clientRequestId,
    ),
    uniqueIndex("attendance_correction_pending_uidx")
      .on(t.userId, t.workDate)
      .where(sql`${t.state} = 'diajukan'`),
    index("attendance_correction_queue_idx").on(
      t.assignedApproverId,
      t.state,
      t.createdAt,
      t.id,
    ),
    index("attendance_correction_history_idx").on(
      t.userId,
      t.workDate,
      t.id,
    ),
    check(
      "attendance_correction_proposal_chk",
      sql`${t.proposedInAt} IS NOT NULL OR ${t.proposedOutAt} IS NOT NULL`,
    ),
    check(
      "attendance_correction_reason_chk",
      sql`char_length(btrim(${t.reason})) BETWEEN 3 AND 500`,
    ),
  ],
);

export const attendanceCorrectionEvents = pgTable(
  "attendance_correction_events",
  {
    id: text("id").primaryKey(),
    requestId: text("request_id")
      .notNull()
      .references(() => attendanceCorrectionRequests.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: attendanceCorrectionActionEnum("action").notNull(),
    oldState: attendanceCorrectionStatusEnum("old_state"),
    newState: attendanceCorrectionStatusEnum("new_state"),
    beforeValues: jsonb("before_values").$type<Record<string, unknown>>(),
    afterValues: jsonb("after_values").$type<Record<string, unknown>>(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("attendance_correction_events_idx").on(
      t.requestId,
      t.createdAt,
      t.id,
    ),
  ],
);

export const attendanceCorrectionEffective = pgTable(
  "attendance_correction_effective",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    side: attendanceCorrectionSideEnum("side").notNull(),
    correctedAt: timestamp("corrected_at", { withTimezone: true }).notNull(),
    requestId: text("request_id")
      .notNull()
      .references(() => attendanceCorrectionRequests.id, { onDelete: "restrict" }),
    approvalEventId: text("approval_event_id")
      .notNull()
      .references(() => attendanceCorrectionEvents.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workDate, t.side] })],
);

export type AttendanceCorrectionRequest =
  typeof attendanceCorrectionRequests.$inferSelect;
export type AttendanceCorrectionEvent =
  typeof attendanceCorrectionEvents.$inferSelect;
export type AttendanceCorrectionEffective =
  typeof attendanceCorrectionEffective.$inferSelect;

// ─── ATTENDANCE REMINDER (F4) ────────────────────────────────────────────────

/**
 * Ledger job reminder absensi per `(userId, workDate, stage)`.
 * Stage: `in_before`, `in_followup`, `out_after`, `out_followup`.
 * State: `pending`, `leased`, `emitted`, `suppressed`, `expired`.
 * Unik per `(user_id, work_date, stage)`; job terminal tidak dibuka kembali.
 */
export const attendanceReminderJobs = pgTable(
  "attendance_reminder_jobs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    stage: varchar("stage", { length: 20 }).notNull(),
    snapshotId: text("snapshot_id").references(
      () => attendanceDaySnapshots.id,
      { onDelete: "set null" },
    ),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    state: varchar("state", { length: 16 }).notNull().default("pending"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    claimToken: text("claim_token"),
    lastReason: varchar("last_reason", { length: 64 }),
    eventId: text("event_id").references(() => notificationEvents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("attendance_reminder_jobs_user_date_stage_uidx").on(
      t.userId,
      t.workDate,
      t.stage,
    ),
    index("attendance_reminder_jobs_due_idx")
      .on(t.dueAt, t.id)
      .where(sql`${t.state} = 'pending'`),
    index("attendance_reminder_jobs_lease_idx")
      .on(t.leaseUntil)
      .where(sql`${t.state} = 'leased'`),
    index("attendance_reminder_jobs_date_user_idx").on(t.workDate, t.userId),
    check("attendance_reminder_jobs_expiry_chk", sql`${t.expiresAt} > ${t.dueAt}`),
    check(
      "attendance_reminder_jobs_state_chk",
      sql`${t.state} IN ('pending','leased','emitted','suppressed','expired')`,
    ),
    check(
      "attendance_reminder_jobs_stage_chk",
      sql`${t.stage} IN ('in_before','in_followup','out_after','out_followup')`,
    ),
  ],
);

/**
 * Watermark/cursor rekonsiliasi proyeksi horizon reminder (batch periodik).
 */
export const attendanceReminderReconciliation = pgTable(
  "attendance_reminder_reconciliation",
  {
    jobKey: text("job_key").primaryKey(),
    cursor: text("cursor"),
    watermark: timestamp("watermark", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

/**
 * Penanda tanggal/user terdampak yang dibangun ulang secara batch.
 * `user_id` null berarti seluruh anggota grup pada tanggal tersebut.
 * Baris penanda dikonsumsi dan dihapus oleh proses rebuild.
 */
export const attendanceReminderDirtyDates = pgTable(
  "attendance_reminder_dirty_dates",
  {
    id: text("id").primaryKey(),
    workDate: date("work_date").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    reason: varchar("reason", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("attendance_reminder_dirty_dates_date_idx").on(t.workDate, t.userId),
  ],
);

export type AttendanceReminderJob = typeof attendanceReminderJobs.$inferSelect;
export type AttendanceReminderReconciliation =
  typeof attendanceReminderReconciliation.$inferSelect;
export type AttendanceReminderDirtyDate =
  typeof attendanceReminderDirtyDates.$inferSelect;

// â”€â”€â”€ PENGAJUAN LEMBUR (OVERTIME) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pengajuanLembur = pgTable(
  "pengajuan_lembur",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tanggal: date("tanggal").notNull(),
    jamMulai: varchar("jam_mulai", { length: 5 }).notNull(),
    jamSelesai: varchar("jam_selesai", { length: 5 }).notNull(),
    durasiMenit: integer("durasi_menit").notNull(),
    alasan: text("alasan").notNull(),
    status: statusLemburEnum("status").notNull().default("diajukan"),
    approvedBy: text("approved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedReason: text("rejected_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    idxLemburUserId: index("idx_lembur_user_id").on(t.userId),
    idxLemburStatus: index("idx_lembur_status").on(t.status),
    idxLemburTanggal: index("idx_lembur_tanggal").on(t.tanggal),
  }),
);

// â”€â”€â”€ PENGAJUAN PENUGASAN (PENGAWAS UJIAN / ADMIN JAGA / LAINNYA) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pengajuanPenugasan = pgTable(
  "pengajuan_penugasan",
  {
    id: text("id").primaryKey(),
    kode: varchar("kode", { length: 40 }).notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jenis: jenisPenugasanEnum("jenis").notNull(),
    sumberJadwal: varchar("sumber_jadwal", { length: 30 })
      .notNull()
      .default("manual"),
    sumberJadwalId: text("sumber_jadwal_id"),
    program: varchar("program", { length: 100 }),
    namaKelas: varchar("nama_kelas", { length: 200 }),
    judulKegiatan: varchar("judul_kegiatan", { length: 255 }).notNull(),
    tanggal: date("tanggal").notNull(),
    jamMulai: varchar("jam_mulai", { length: 5 }).notNull(),
    jamSelesai: varchar("jam_selesai", { length: 5 }).notNull(),
    durasiMenit: integer("durasi_menit").notNull(),
    lokasi: varchar("lokasi", { length: 200 }),
    isTukarJadwal: boolean("is_tukar_jadwal").default(false).notNull(),
    penggantiDariNama: varchar("pengganti_dari_nama", { length: 200 }),
    keterangan: text("keterangan"),
    status: statusPenugasanEnum("status").notNull().default("menunggu_pic"),
    picUserId: text("pic_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    picReviewedBy: text("pic_reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    picReviewedAt: timestamp("pic_reviewed_at", { withTimezone: true }),
    picCatatan: text("pic_catatan"),
    koreksiCatatan: text("koreksi_catatan"),
    koreksiOleh: text("koreksi_oleh").references(() => users.id, {
      onDelete: "set null",
    }),
    koreksiAt: timestamp("koreksi_at", { withTimezone: true }),
    revisiCount: integer("revisi_count").default(0).notNull(),
    hrdApprovedBy: text("hrd_approved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    hrdApprovedAt: timestamp("hrd_approved_at", { withTimezone: true }),
    hrdCatatan: text("hrd_catatan"),
    riwayat: jsonb("riwayat")
      .$type<PenugasanRiwayatItem[]>()
      .default([])
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    idxPenugasanUserId: index("idx_pengajuan_penugasan_user_id").on(t.userId),
    idxPenugasanPicUserId: index("idx_pengajuan_penugasan_pic_user_id").on(
      t.picUserId,
    ),
    idxPenugasanStatus: index("idx_pengajuan_penugasan_status").on(t.status),
    idxPenugasanTanggal: index("idx_pengajuan_penugasan_tanggal").on(t.tanggal),
    idxPenugasanUserTanggal: index("idx_pengajuan_penugasan_user_tanggal").on(
      t.userId,
      t.tanggal,
    ),
    idxPenugasanSumber: index("idx_pengajuan_penugasan_sumber").on(
      t.sumberJadwal,
      t.sumberJadwalId,
    ),
  }),
);

/**
 * C2: sesi clock khusus Penugasan yang terpisah dari absensi harian. Dipakai
 * ketika pegawai sudah/akan punya sesi reguler pada work date yang sama
 * (mis. shift 09–16 lalu Penugasan 19–21). Sesi reguler di
 * `absensi_karyawan` tidak berubah dan rekap reguler tetap membaca tabel itu.
 */
export const attendancePenugasanSessions = pgTable(
  "attendance_penugasan_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    penugasanId: text("penugasan_id").references(() => pengajuanPenugasan.id, {
      onDelete: "set null",
    }),
    workDate: date("work_date").notNull(),
    modeKerja: modeKerjaAbsensiEnum("mode_kerja").notNull(),
    jamMasuk: timestamp("jam_masuk", { withTimezone: true }).notNull(),
    jamPulang: timestamp("jam_pulang", { withTimezone: true }),
    latMasuk: doublePrecision("lat_masuk"),
    lngMasuk: doublePrecision("lng_masuk"),
    jarakMasukMeter: integer("jarak_masuk_meter"),
    latPulang: doublePrecision("lat_pulang"),
    lngPulang: doublePrecision("lng_pulang"),
    jarakPulangMeter: integer("jarak_pulang_meter"),
    catatan: text("catatan"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("attendance_penugasan_sessions_penugasan_uidx")
      .on(t.penugasanId)
      .where(sql`penugasan_id IS NOT NULL`),
    uniqueIndex("attendance_penugasan_sessions_open_user_uidx")
      .on(t.userId)
      .where(sql`jam_pulang IS NULL`),
    index("attendance_penugasan_sessions_user_date_idx").on(t.userId, t.workDate),
    check(
      "attendance_penugasan_sessions_order_chk",
      sql`${t.jamPulang} IS NULL OR ${t.jamPulang} >= ${t.jamMasuk}`,
    ),
  ],
);

// â”€â”€â”€ SALDO CUTI KARYAWAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const saldoCutiTahunan = pgTable(
  "saldo_cuti_tahunan",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tahun: integer("tahun").notNull(),
    kuotaAwal: integer("kuota_awal").notNull().default(12),
    cutiTerpakai: integer("cuti_terpakai").notNull().default(0),
    cutiBersamaTerpakai: integer("cuti_bersama_terpakai").notNull().default(0),
    sisaCuti: integer("sisa_cuti").notNull().default(12),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    uniqUserTahun: uniqueIndex("uniq_saldo_cuti_user_tahun").on(t.userId, t.tahun),
    idxSaldoCutiTahun: index("idx_saldo_cuti_tahun").on(t.tahun),
  }),
);

export const saldoCutiKompensasi = pgTable(
  "saldo_cuti_kompensasi",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tahun: integer("tahun").notNull(),
    kuota: integer("kuota").notNull().default(2),
    terpakai: integer("terpakai").notNull().default(0),
    sisa: integer("sisa").notNull().default(2),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    uniqUserTahun: uniqueIndex("uniq_cuti_kompensasi_user_tahun").on(t.userId, t.tahun),
  }),
);

export const cutiBersama = pgTable(
  "cuti_bersama",
  {
    id: serial("id").primaryKey(),
    tahun: integer("tahun").notNull(),
    tanggal: date("tanggal").notNull(),
    keterangan: varchar("keterangan", { length: 200 }).notNull(),
    memotongSaldo: boolean("memotong_saldo").notNull().default(true),
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => ({
    uniqTanggal: uniqueIndex("uniq_cuti_bersama_tanggal").on(t.tanggal),
    idxCutiBersamaTahun: index("idx_cuti_bersama_tahun").on(t.tahun),
  }),
);

export const konfigurasiCuti = pgTable(
  "konfigurasi_cuti",
  {
    id: serial("id").primaryKey(),
    tahun: integer("tahun").notNull(),
    kuotaCutiTahunan: integer("kuota_cuti_tahunan").notNull().default(12),
    kuotaCutiKompensasi: integer("kuota_cuti_kompensasi").notNull().default(2),
    maksimalPotongCutiBersama: integer("maksimal_potong_cuti_bersama").notNull().default(2),
    jumlahTahapApproval: integer("jumlah_tahap_approval").notNull().default(2),
    labelTahap1: varchar("label_tahap_1", { length: 100 })
      .notNull()
      .default("Atasan Langsung / Koordinator"),
    labelTahap2: varchar("label_tahap_2", { length: 100 })
      .notNull()
      .default("HRD / Direktur Eksekutif"),
    defaultApproverTahap2Id: text("default_approver_tahap_2_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    updatedBy: text("updated_by").references(() => users.id),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (t) => ({
    uniqTahun: uniqueIndex("uniq_konfigurasi_cuti_tahun").on(t.tahun),
  }),
);

// â”€â”€â”€ PENILAIAN KINERJA KARYAWAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const statusPenilaianEnum = pgEnum("status_penilaian", [
  "draft",
  "submitted",
  "reviewed",
  "finalized",
]);

export const tipePenilaianTemplateEnum = pgEnum("tipe_penilaian_template", [
  "tugas",
  "perilaku",
]);

export const statusPeriodePenilaianEnum = pgEnum("status_periode_penilaian", [
  "open",
  "closed",
]);

export const penilaianPeriode = pgTable("penilaian_periode", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 100 }).notNull(),
  tahun: integer("tahun").notNull(),
  kuartal: integer("kuartal").notNull(), // 1-4
  tanggalMulai: date("tanggal_mulai").notNull(),
  tanggalSelesai: date("tanggal_selesai").notNull(),
  status: statusPeriodePenilaianEnum("status").notNull().default("open"),
  createdBy: text("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const penilaianTemplate = pgTable(
  "penilaian_template",
  {
    id: serial("id").primaryKey(),
    nama: varchar("nama", { length: 200 }).notNull(),
    tipe: tipePenilaianTemplateEnum("tipe").notNull(),
    divisiId: integer("divisi_id").references(() => divisi.id),
    jabatan: varchar("jabatan", { length: 150 }),
    isDefault: boolean("is_default").default(false).notNull(),
    createdBy: text("created_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    idxTemplateTipe: index("idx_penilaian_template_tipe").on(t.tipe),
    idxTemplateDivisi: index("idx_penilaian_template_divisi").on(t.divisiId),
  }),
);

export const penilaianTemplateItem = pgTable(
  "penilaian_template_item",
  {
    id: serial("id").primaryKey(),
    templateId: integer("template_id")
      .notNull()
      .references(() => penilaianTemplate.id, { onDelete: "cascade" }),
    nomor: integer("nomor").notNull(),
    keterangan: text("keterangan").notNull(),
    bobot: numeric("bobot", { precision: 4, scale: 3 }).notNull(), // e.g. 0.100
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    idxItemTemplate: index("idx_penilaian_template_item_template").on(
      t.templateId,
    ),
  }),
);

export const penilaianKinerja = pgTable(
  "penilaian_kinerja",
  {
    id: text("id").primaryKey(), // uuid
    periodeId: integer("periode_id")
      .notNull()
      .references(() => penilaianPeriode.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    penilaiId: text("penilai_id")
      .notNull()
      .references(() => users.id),
    templateTugasId: integer("template_tugas_id").references(
      () => penilaianTemplate.id,
    ),
    templatePerilakuId: integer("template_perilaku_id").references(
      () => penilaianTemplate.id,
    ),
    totalNilaiTugas: numeric("total_nilai_tugas", { precision: 5, scale: 2 }),
    totalNilaiPerilaku: numeric("total_nilai_perilaku", {
      precision: 5,
      scale: 2,
    }),
    nilaiAkhir: numeric("nilai_akhir", { precision: 5, scale: 2 }),
    status: statusPenilaianEnum("status").notNull().default("draft"),
    catatan: text("catatan"),
    reviewedBy: text("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    idxPenilaianPeriode: index("idx_penilaian_kinerja_periode").on(t.periodeId),
    idxPenilaianUser: index("idx_penilaian_kinerja_user").on(t.userId),
    idxPenilaianStatus: index("idx_penilaian_kinerja_status").on(t.status),
    uniqPenilaianPerUser: uniqueIndex("uniq_penilaian_per_user_periode").on(
      t.userId,
      t.periodeId,
    ),
  }),
);

export const penilaianKinerjaDetail = pgTable(
  "penilaian_kinerja_detail",
  {
    id: serial("id").primaryKey(),
    penilaianId: text("penilaian_id")
      .notNull()
      .references(() => penilaianKinerja.id, { onDelete: "cascade" }),
    templateItemId: integer("template_item_id")
      .notNull()
      .references(() => penilaianTemplateItem.id),
    tipe: tipePenilaianTemplateEnum("tipe").notNull(),
    nilai: integer("nilai").notNull().default(0), // 0-100
    bobot: numeric("bobot", { precision: 4, scale: 3 }).notNull(), // snapshot bobot
    nilaiTerbobot: numeric("nilai_terbobot", { precision: 5, scale: 2 }).notNull(),
    keterangan: text("keterangan"),
  },
  (t) => ({
    idxDetailPenilaian: index("idx_penilaian_detail_penilaian").on(
      t.penilaianId,
    ),
    idxDetailTipe: index("idx_penilaian_detail_tipe").on(t.tipe),
  }),
);

// â”€â”€â”€ TYPE EXPORTS (Penilaian Kinerja) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PenilaianPeriode = typeof penilaianPeriode.$inferSelect;
export type NewPenilaianPeriode = typeof penilaianPeriode.$inferInsert;
export type PenilaianTemplate = typeof penilaianTemplate.$inferSelect;
export type NewPenilaianTemplate = typeof penilaianTemplate.$inferInsert;
export type PenilaianTemplateItem = typeof penilaianTemplateItem.$inferSelect;
export type NewPenilaianTemplateItem = typeof penilaianTemplateItem.$inferInsert;
export type PenilaianKinerja = typeof penilaianKinerja.$inferSelect;
export type NewPenilaianKinerja = typeof penilaianKinerja.$inferInsert;
export type PenilaianKinerjaDetail = typeof penilaianKinerjaDetail.$inferSelect;
export type NewPenilaianKinerjaDetail = typeof penilaianKinerjaDetail.$inferInsert;

// â”€â”€â”€ TYPE EXPORTS (DingTalk) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type AbsensiKaryawan = typeof absensiKaryawan.$inferSelect;
export type NewAbsensiKaryawan = typeof absensiKaryawan.$inferInsert;
export type PengajuanCuti = typeof pengajuanCuti.$inferSelect;
export type NewPengajuanCuti = typeof pengajuanCuti.$inferInsert;
export type CutiApprovalStep = typeof cutiApprovalSteps.$inferSelect;
export type NewCutiApprovalStep = typeof cutiApprovalSteps.$inferInsert;
export type DingtalkConfig = typeof dingtalkConfig.$inferSelect;
export type NewDingtalkConfig = typeof dingtalkConfig.$inferInsert;
export type AbsensiConfig = typeof absensiConfig.$inferSelect;
export type NewAbsensiConfig = typeof absensiConfig.$inferInsert;
export type PengajuanLembur = typeof pengajuanLembur.$inferSelect;
export type NewPengajuanLembur = typeof pengajuanLembur.$inferInsert;
export type PengajuanPenugasan = typeof pengajuanPenugasan.$inferSelect;
export type NewPengajuanPenugasan = typeof pengajuanPenugasan.$inferInsert;

// â”€â”€â”€ TYPE EXPORTS (Saldo Cuti) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type SaldoCutiTahunan = typeof saldoCutiTahunan.$inferSelect;
export type NewSaldoCutiTahunan = typeof saldoCutiTahunan.$inferInsert;
export type SaldoCutiKompensasi = typeof saldoCutiKompensasi.$inferSelect;
export type NewSaldoCutiKompensasi = typeof saldoCutiKompensasi.$inferInsert;
export type CutiBersama = typeof cutiBersama.$inferSelect;
export type NewCutiBersama = typeof cutiBersama.$inferInsert;
export type KonfigurasiCuti = typeof konfigurasiCuti.$inferSelect;
export type NewKonfigurasiCuti = typeof konfigurasiCuti.$inferInsert;

// â”€â”€â”€ TYPE EXPORTS (Penomoran Sertifikat) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type CertificateProgram = typeof certificatePrograms.$inferSelect;
export type NewCertificateProgram = typeof certificatePrograms.$inferInsert;
export type CertificateClassType = typeof certificateClassTypes.$inferSelect;
export type NewCertificateClassType = typeof certificateClassTypes.$inferInsert;
export type CertificateBatch = typeof certificateBatches.$inferSelect;
export type NewCertificateBatch = typeof certificateBatches.$inferInsert;
export type CertificateItem = typeof certificateItems.$inferSelect;
export type NewCertificateItem = typeof certificateItems.$inferInsert;

// â”€â”€â”€ TYPE EXPORTS (Invoice & Kuitansi) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;
export type KuitansiCounter = typeof kuitansiCounter.$inferSelect;
export type Kuitansi = typeof kuitansi.$inferSelect;
export type NewKuitansi = typeof kuitansi.$inferInsert;


// â”€â”€â”€ PPL EVALUASI ENUMS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const kategoriPplEnum = pgEnum("kategori_ppl", [
  "Perpajakan",
  "Sistem Informasi & Softskill",
  "Akuntansi Keuangan",
  "Audit",
  "Akuntansi Syariah",
  "Akuntansi Manajemen",
  "Akuntansi Manajemen dan Manajemen Keuangan",
  "Akuntansi Perpajakan",
  "Manajemen Keuangan",
  "Akuntansi Keuangan & Softskill",
  "Akuntansi Keuangan dan Manajemen Keuangan",
  "Manajemen Strategik",
  "SAK & PSAK",
]);

export const statusPplEnum = pgEnum("status_ppl", [
  "aktif",
  "archived",
]);

export const tipeEvaluasiEnum = pgEnum("tipe_evaluasi", [
  "evaluasi_umum",
  "evaluasi_materi",
  "evaluasi_narasumber",
  "evaluasi_logistik",
]);

// â”€â”€â”€ PPL KEGIATAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplKegiatan = pgTable("ppl_kegiatan", {
  id: serial("id").primaryKey(),
  namaKegiatan: varchar("nama_kegiatan", { length: 255 }).notNull(),
  kategoriPpl: kategoriPplEnum("kategori_ppl").notNull(),
  tipePelaksanaan: tipePelaksanaanEnum("tipe_pelaksanaan").notNull(),
  statusEvent: statusPplEnum("status_event").default("aktif").notNull(),
  tanggalMulai: date("tanggal_mulai").notNull(),
  tanggalSelesai: date("tanggal_selesai").notNull(),
  lokasi: varchar("lokasi", { length: 255 }),
  skp: integer("skp").notNull(),
  pendaftar: integer("pendaftar").default(0).notNull(),
  realisasiHadir: integer("realisasi_hadir").default(0).notNull(),
  createdBy: text("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ PPL NARASUMBER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplNarasumber = pgTable("ppl_narasumber", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 200 }).notNull(),
  email: varchar("email", { length: 150 }).unique().notNull(),
  noTelepon: varchar("no_telepon", { length: 30 }),
  isActive: boolean("is_active").default(true).notNull(),
  feePerSkp: integer("fee_per_skp").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const pplNarasumberExpertise = pgTable("ppl_narasumber_expertise", {
  id: serial("id").primaryKey(),
  narasumberId: integer("narasumber_id")
    .notNull()
    .references(() => pplNarasumber.id, { onDelete: "cascade" }),
  kategoriPpl: kategoriPplEnum("kategori_ppl").notNull(),
  topik: jsonb("topik").$type<string[]>().default([]).notNull(),
}, (t) => ({
  narasumberIdx: index("ppl_narasumber_expertise_narasumber_idx").on(t.narasumberId),
  uniqueNarasumberKategori: uniqueIndex("ppl_narasumber_expertise_unique").on(t.narasumberId, t.kategoriPpl),
}));

// â”€â”€â”€ PPL KEGIATAN-NARASUMBER ASSIGNMENT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplKegiatanNarasumber = pgTable("ppl_kegiatan_narasumber", {
  id: serial("id").primaryKey(),
  kegiatanId: integer("kegiatan_id")
    .notNull()
    .references(() => pplKegiatan.id, { onDelete: "cascade" }),
  narasumberId: integer("narasumber_id")
    .notNull()
    .references(() => pplNarasumber.id, { onDelete: "restrict" }),
  topik: varchar("topik", { length: 200 }),
  totalHonorarium: integer("total_honorarium").default(0).notNull(),
}, (t) => ({
  kegiatanIdx: index("ppl_kegiatan_narasumber_kegiatan_idx").on(t.kegiatanId),
  narasumberIdx: index("ppl_kegiatan_narasumber_narasumber_idx").on(t.narasumberId),
}));

// â”€â”€â”€ PPL KUESIONER TEMPLATE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplKuesionerTemplate = pgTable("ppl_kuesioner_template", {
  id: serial("id").primaryKey(),
  nama: varchar("nama", { length: 200 }).notNull(),
  configJson: jsonb("config_json").$type<FormField[]>().notNull(),
  tipeEvaluasi: tipeEvaluasiEnum("tipe_evaluasi").default("evaluasi_umum").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// â”€â”€â”€ PPL KUESIONER LINK (kegiatan <-> template) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplKuesionerLink = pgTable("ppl_kuesioner_link", {
  id: serial("id").primaryKey(),
  kegiatanId: integer("kegiatan_id")
    .notNull()
    .references(() => pplKegiatan.id, { onDelete: "cascade" }),
  templateId: integer("template_id")
    .notNull()
    .references(() => pplKuesionerTemplate.id, { onDelete: "restrict" }),
  accessToken: varchar("access_token", { length: 64 }).unique().notNull(),
  isActive: boolean("is_active").default(false).notNull(),
  tipeEvaluasi: tipeEvaluasiEnum("tipe_evaluasi").default("evaluasi_umum").notNull(),
  activatedAt: timestamp("activated_at"),
  deactivatedAt: timestamp("deactivated_at"),
}, (t) => ({
  kegiatanIdx: index("ppl_kuesioner_link_kegiatan_idx").on(t.kegiatanId),
  tokenIdx: uniqueIndex("ppl_kuesioner_link_token_idx").on(t.accessToken),
}));

// â”€â”€â”€ PPL KUESIONER RESPONSE â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplKuesionerResponse = pgTable("ppl_kuesioner_response", {
  id: serial("id").primaryKey(),
  linkId: integer("link_id")
    .notNull()
    .references(() => pplKuesionerLink.id, { onDelete: "cascade" }),
  namaResponden: varchar("nama_responden", { length: 200 }).notNull(),
  emailResponden: varchar("email_responden", { length: 150 }).notNull(),
  answersJson: jsonb("answers_json").$type<Record<string, unknown>>().notNull(),
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
}, (t) => ({
  linkIdx: index("ppl_kuesioner_response_link_idx").on(t.linkId),
  uniqueResponden: uniqueIndex("ppl_kuesioner_response_unique_responden").on(
    t.linkId,
    sql`lower(${t.namaResponden})`,
    sql`lower(${t.emailResponden})`,
  ),
}));

// â”€â”€â”€ PPL TEMA BANK â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const pplTemaBank = pgTable("ppl_tema_bank", {
  id: serial("id").primaryKey(),
  namaTema: varchar("nama_tema", { length: 255 }).notNull(),
  kategoriPpl: kategoriPplEnum("kategori_ppl").notNull(),

  latarBelakang: text("latar_belakang"),
  susunanMateri: jsonb("susunan_materi").$type<MateriItem[]>().default([]).notNull(),
  benefit: jsonb("benefit").$type<string[]>().default([]).notNull(),
  targetPeserta: text("target_peserta"),

  durasiHari: integer("durasi_hari").default(1).notNull(),
  tipePelaksanaanDefault: tipePelaksanaanEnum("tipe_pelaksanaan_default"),
  rekomendasiNarasumberIds: jsonb("rekomendasi_narasumber_ids").$type<number[]>().default([]).notNull(),
  defaultTemplateIds: jsonb("default_template_ids").$type<number[]>().default([]).notNull(),

  tags: jsonb("tags").$type<string[]>().default([]).notNull(),
  usageCount: integer("usage_count").default(0).notNull(),
  lastUsedAt: timestamp("last_used_at"),

  sourceKegiatanId: integer("source_kegiatan_id").references(() => pplKegiatan.id, { onDelete: "set null" }),

  createdBy: text("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => ({
  namaTemaIdx: index("ppl_tema_bank_nama_idx").on(t.namaTema),
  kategoriIdx: index("ppl_tema_bank_kategori_idx").on(t.kategoriPpl),
  tagsIdx: index("ppl_tema_bank_tags_idx").on(t.tags),
}));

// â”€â”€â”€ TYPE EXPORTS (PPL Evaluasi) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PplKegiatan = typeof pplKegiatan.$inferSelect;
export type NewPplKegiatan = typeof pplKegiatan.$inferInsert;
export type PplNarasumber = typeof pplNarasumber.$inferSelect;
export type NewPplNarasumber = typeof pplNarasumber.$inferInsert;
export type PplNarasumberExpertise = typeof pplNarasumberExpertise.$inferSelect;
export type NewPplNarasumberExpertise = typeof pplNarasumberExpertise.$inferInsert;
export type PplKegiatanNarasumber = typeof pplKegiatanNarasumber.$inferSelect;
export type NewPplKegiatanNarasumber = typeof pplKegiatanNarasumber.$inferInsert;
export type PplKuesionerTemplate = typeof pplKuesionerTemplate.$inferSelect;
export type NewPplKuesionerTemplate = typeof pplKuesionerTemplate.$inferInsert;
export type PplKuesionerLink = typeof pplKuesionerLink.$inferSelect;
export type NewPplKuesionerLink = typeof pplKuesionerLink.$inferInsert;
export type PplKuesionerResponse = typeof pplKuesionerResponse.$inferSelect;
export type NewPplKuesionerResponse = typeof pplKuesionerResponse.$inferInsert;
export type PplTemaBank = typeof pplTemaBank.$inferSelect;
export type NewPplTemaBank = typeof pplTemaBank.$inferInsert;

// â”€â”€â”€ PEOPLE LINK (Unified People Directory) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const peopleLink = pgTable("people_link", {
  id: serial("id").primaryKey(),
  pplNarasumberId: integer("ppl_narasumber_id").references(() => pplNarasumber.id, { onDelete: "cascade" }),
  instructorId: text("instructor_id").references(() => instructors.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  pplNarasumberIdx: uniqueIndex("people_link_ppl_narasumber_idx").on(t.pplNarasumberId),
  instructorIdx: uniqueIndex("people_link_instructor_idx").on(t.instructorId),
  userIdx: index("people_link_user_idx").on(t.userId),
}));

export type PeopleLink = typeof peopleLink.$inferSelect;
export type NewPeopleLink = typeof peopleLink.$inferInsert;

// â”€â”€â”€ EMAIL TEMPLATE MANAGER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const emailTemplateCategoryEnum = pgEnum("email_template_category", [
  "persuratan",
  "akademik",
  "keuangan",
  "auth",
  "sistem",
  "ppl",
  "custom",
]);

export const emailLayouts = pgTable("email_layouts", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  headerHtml: text("header_html"),
  footerHtml: text("footer_html"),
  cssInline: text("css_inline"),
  isDefault: boolean("is_default").default(false).notNull(),
  createdBy: text("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    templateKey: varchar("template_key", { length: 100 }).notNull().unique(),
    templateName: varchar("template_name", { length: 300 }).notNull(),
    description: text("description"),
    category: emailTemplateCategoryEnum("category").notNull(),
    subject: varchar("subject", { length: 500 }).notNull(),
    bodyBlocks: jsonb("body_blocks").notNull(), // TemplateBlock[]
    compiledHtml: text("compiled_html").notNull(),
    compiledText: text("compiled_text"),
    layoutId: text("layout_id").references(() => emailLayouts.id, {
      onDelete: "set null",
    }),
    isSystem: boolean("is_system").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    version: integer("version").default(1).notNull(),
    createdBy: text("created_by").references(() => users.id),
    updatedBy: text("updated_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("et_category_idx").on(t.category),
    index("et_active_idx").on(t.isActive),
  ],
);

export const emailTemplateVersions = pgTable(
  "email_template_versions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    templateId: text("template_id")
      .notNull()
      .references(() => emailTemplates.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    subject: varchar("subject", { length: 500 }).notNull(),
    bodyBlocks: jsonb("body_blocks").notNull(),
    compiledHtml: text("compiled_html").notNull(),
    compiledText: text("compiled_text"),
    changedBy: text("changed_by").references(() => users.id),
    changedAt: timestamp("changed_at").defaultNow().notNull(),
    changeNote: text("change_note"),
  },
  (t) => [index("etv_template_version_idx").on(t.templateId, t.version)],
);

export const emailSendStatusEnum = pgEnum("email_send_status", [
  "sent",
  "failed",
  "bounced",
]);

export const emailSendLogs = pgTable(
  "email_send_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    templateKey: varchar("template_key", { length: 100 }),
    recipientEmail: varchar("recipient_email", { length: 300 }).notNull(),
    recipientName: varchar("recipient_name", { length: 200 }),
    subject: varchar("subject", { length: 500 }).notNull(),
    status: emailSendStatusEnum("status").notNull(),
    provider: emailProviderEnum("provider").notNull(),
    errorMessage: text("error_message"),
    metadata: jsonb("metadata"), // variables used, trigger context
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (t) => [
    index("esl_template_idx").on(t.templateKey),
    index("esl_status_idx").on(t.status),
    index("esl_sent_at_idx").on(t.sentAt),
  ],
);

// â”€â”€â”€ TYPE EXPORTS (Email Template Manager) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type EmailLayout = typeof emailLayouts.$inferSelect;
export type NewEmailLayout = typeof emailLayouts.$inferInsert;
export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type NewEmailTemplate = typeof emailTemplates.$inferInsert;
export type EmailTemplateVersion = typeof emailTemplateVersions.$inferSelect;
export type NewEmailTemplateVersion = typeof emailTemplateVersions.$inferInsert;
export type EmailSendLog = typeof emailSendLogs.$inferSelect;
export type NewEmailSendLog = typeof emailSendLogs.$inferInsert;

// â”€â”€â”€ TFT (Training for Trainers) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const statusPeriodeTftEnum = pgEnum("status_periode_tft", [
  "draft",
  "buka",
  "tutup",
  "penilaian",
  "selesai",
]);

export const statusPendaftarTftEnum = pgEnum("status_pendaftar_tft", [
  "baru",
  "review",
  "diterima",
  "ditolak",
]);

export const programTftEnum = pgEnum("program_tft", [
  "brevet_ab",
  "brevet_c",
  "all",
]);

export const periodeTft = pgTable("periode_tft", {
  id: text("id").primaryKey(),
  judul: varchar("judul", { length: 300 }).notNull(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  deskripsi: text("deskripsi"),
  tanggalMulai: date("tanggal_mulai").notNull(),
  tanggalSelesai: date("tanggal_selesai").notNull(),
  waktuMulai: varchar("waktu_mulai", { length: 5 }),
  waktuSelesai: varchar("waktu_selesai", { length: 5 }),
  lokasi: varchar("lokasi", { length: 300 }),
  batasPendaftaran: timestamp("batas_pendaftaran"),
  status: statusPeriodeTftEnum("status").default("draft").notNull(),
  program: programTftEnum("program").notNull(),
  maxPeserta: integer("max_peserta"),
  skorMinimum: numeric("skor_minimum", { precision: 5, scale: 2 }),
  catatanInternal: text("catatan_internal"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const pendaftarTft = pgTable(
  "pendaftar_tft",
  {
    id: text("id").primaryKey(),
    periodeId: text("periode_id")
      .notNull()
      .references(() => periodeTft.id, { onDelete: "cascade" }),
    namaLengkap: varchar("nama_lengkap", { length: 200 }).notNull(),
    email: varchar("email", { length: 150 }).notNull(),
    noHp: varchar("no_hp", { length: 30 }).notNull(),
    pekerjaan: text("pekerjaan"),
    alamatPekerjaan: text("alamat_pekerjaan"),
    alamatDomisili: text("alamat_domisili"),
    materiBrevetAb: text("materi_brevet_ab")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    materiBrevetC: text("materi_brevet_c")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    bersediaHadir: boolean("bersedia_hadir").default(true).notNull(),
    cvStorageKey: text("cv_storage_key"),
    cvOriginalName: varchar("cv_original_name", { length: 300 }),
    status: statusPendaftarTftEnum("status").default("baru").notNull(),
    skorAkhir: numeric("skor_akhir", { precision: 5, scale: 2 }),
    catatanAdmin: text("catatan_admin"),
    reviewedBy: text("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at"),
    instructorId: text("instructor_id").references(() => instructors.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    periodeIdx: index("idx_pendaftar_tft_periode").on(t.periodeId),
    emailIdx: index("idx_pendaftar_tft_email").on(t.email),
    statusIdx: index("idx_pendaftar_tft_status").on(t.status),
    uniquePeriodeEmail: uniqueIndex("uniq_pendaftar_tft_periode_email").on(t.periodeId, t.email),
  }),
);

export const kriteriaPenilaianTft = pgTable(
  "kriteria_penilaian_tft",
  {
    id: text("id").primaryKey(),
    periodeId: text("periode_id")
      .notNull()
      .references(() => periodeTft.id, { onDelete: "cascade" }),
    nama: varchar("nama", { length: 200 }).notNull(),
    deskripsi: text("deskripsi"),
    bobot: numeric("bobot", { precision: 5, scale: 2 }).notNull(),
    skorMin: numeric("skor_min", { precision: 5, scale: 2 }).default("0").notNull(),
    skorMax: numeric("skor_max", { precision: 5, scale: 2 }).default("100").notNull(),
    urutan: integer("urutan").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    periodeIdx: index("idx_kriteria_tft_periode").on(t.periodeId),
  }),
);

export const penilaiTft = pgTable(
  "penilai_tft",
  {
    id: text("id").primaryKey(),
    periodeId: text("periode_id")
      .notNull()
      .references(() => periodeTft.id, { onDelete: "cascade" }),
    nama: varchar("nama", { length: 200 }).notNull(),
    jabatan: varchar("jabatan", { length: 200 }),
    instansi: varchar("instansi", { length: 200 }),
    catatan: text("catatan"),
    finalizedAt: timestamp("finalized_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    periodeIdx: index("idx_penilai_tft_periode").on(t.periodeId),
  }),
);

export const nilaiTft = pgTable(
  "nilai_tft",
  {
    id: text("id").primaryKey(),
    periodeId: text("periode_id")
      .notNull()
      .references(() => periodeTft.id, { onDelete: "cascade" }),
    pendaftarId: text("pendaftar_id")
      .notNull()
      .references(() => pendaftarTft.id, { onDelete: "cascade" }),
    penilaiId: text("penilai_id")
      .notNull()
      .references(() => penilaiTft.id, { onDelete: "cascade" }),
    kriteriaId: text("kriteria_id")
      .notNull()
      .references(() => kriteriaPenilaianTft.id, { onDelete: "cascade" }),
    skor: numeric("skor", { precision: 5, scale: 2 }).notNull(),
    catatan: text("catatan"),
    inputBy: text("input_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    periodeIdx: index("idx_nilai_tft_periode").on(t.periodeId),
    pendaftarIdx: index("idx_nilai_tft_pendaftar").on(t.pendaftarId),
    penilaiIdx: index("idx_nilai_tft_penilai").on(t.penilaiId),
    uniqueNilai: uniqueIndex("uniq_nilai_tft").on(t.pendaftarId, t.penilaiId, t.kriteriaId),
  }),
);

// â”€â”€â”€ PERTANYAAN CUSTOM TFT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const tipePertanyaanTftEnum = pgEnum("tipe_pertanyaan_tft", [
  "text",
  "textarea",
  "radio",
  "checkbox",
  "select",
  "number",
  "file",
]);

export const pertanyaanTft = pgTable(
  "pertanyaan_tft",
  {
    id: text("id").primaryKey(),
    periodeId: text("periode_id")
      .notNull()
      .references(() => periodeTft.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 500 }).notNull(),
    deskripsi: text("deskripsi"), // helper text di bawah field
    tipe: tipePertanyaanTftEnum("tipe").notNull(),
    wajib: boolean("wajib").default(false).notNull(),
    opsi: text("opsi").array().default(sql`'{}'::text[]`), // untuk radio/checkbox/select
    urutan: integer("urutan").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    periodeIdx: index("idx_pertanyaan_tft_periode").on(t.periodeId),
  }),
);

export const jawabanTft = pgTable(
  "jawaban_tft",
  {
    id: text("id").primaryKey(),
    pendaftarId: text("pendaftar_id")
      .notNull()
      .references(() => pendaftarTft.id, { onDelete: "cascade" }),
    pertanyaanId: text("pertanyaan_id")
      .notNull()
      .references(() => pertanyaanTft.id, { onDelete: "cascade" }),
    nilai: text("nilai"), // single value for text/textarea/radio/select/number
    nilaiArray: text("nilai_array").array().default(sql`'{}'::text[]`), // for checkbox (multi-select)
    fileStorageKey: text("file_storage_key"), // for file type
    fileOriginalName: varchar("file_original_name", { length: 300 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    pendaftarIdx: index("idx_jawaban_tft_pendaftar").on(t.pendaftarId),
    pertanyaanIdx: index("idx_jawaban_tft_pertanyaan").on(t.pertanyaanId),
    uniqueJawaban: uniqueIndex("uniq_jawaban_tft").on(t.pendaftarId, t.pertanyaanId),
  }),
);

// â”€â”€â”€ TYPE EXPORTS (TFT) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export type PeriodeTft = typeof periodeTft.$inferSelect;
export type NewPeriodeTft = typeof periodeTft.$inferInsert;
export type PendaftarTft = typeof pendaftarTft.$inferSelect;
export type NewPendaftarTft = typeof pendaftarTft.$inferInsert;
export type KriteriaPenilaianTft = typeof kriteriaPenilaianTft.$inferSelect;
export type NewKriteriaPenilaianTft = typeof kriteriaPenilaianTft.$inferInsert;
export type PenilaiTft = typeof penilaiTft.$inferSelect;
export type NewPenilaiTft = typeof penilaiTft.$inferInsert;
export type NilaiTft = typeof nilaiTft.$inferSelect;
export type NewNilaiTft = typeof nilaiTft.$inferInsert;
export type PertanyaanTft = typeof pertanyaanTft.$inferSelect;
export type NewPertanyaanTft = typeof pertanyaanTft.$inferInsert;
export type JawabanTft = typeof jawabanTft.$inferSelect;
export type NewJawabanTft = typeof jawabanTft.$inferInsert;

// â”€â”€â”€ CATATAN & LOGBOOK ADMIN WEEKEND â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const weekendBriefings = pgTable(
  "weekend_briefings",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    periodType: varchar("period_type", { length: 10 }).default("weekend").notNull(),
    weekendStartDate: date("weekend_start_date").notNull(), // Awal periode (Senin / Sabtu)
    weekendEndDate: date("weekend_end_date").notNull(), // Akhir periode (Jumat / Minggu)
    title: varchar("title", { length: 200 }).notNull(),
    summaryNote: text("summary_note"),
    picUserId: text("pic_user_id").references(() => users.id, { onDelete: "set null" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedBy: text("updated_by").references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_weekend_briefing_start_date").on(t.weekendStartDate),
    index("idx_logbook_period_start").on(t.periodType, t.weekendStartDate),
    check("course_logbook_period_type_check", sql`${t.periodType} IN ('weekdays', 'weekend')`),
  ],
);

export const weekendBriefingComments = pgTable(
  "weekend_briefing_comments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    briefingId: text("briefing_id")
      .notNull()
      .references(() => weekendBriefings.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    content: text("content").notNull(),
    attachmentUrl: text("attachment_url"),
    attachmentName: varchar("attachment_name", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("idx_wbc_briefing_created").on(t.briefingId, t.createdAt)],
);

export const weekendBriefingAcks = pgTable(
  "weekend_briefing_acks",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    briefingId: text("briefing_id")
      .notNull()
      .references(() => weekendBriefings.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    note: varchar("note", { length: 255 }),
    acknowledgedAt: timestamp("acknowledged_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_weekend_briefing_ack").on(t.briefingId, t.userId)],
);

export const weekendLogbookEntries = pgTable(
  "weekend_logbook_entries",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    briefingId: text("briefing_id")
      .notNull()
      .references(() => weekendBriefings.id, { onDelete: "cascade" }),
    eventDate: date("event_date").notNull(),
    eventTime: varchar("event_time", { length: 5 }),
    lokasi: varchar("lokasi", { length: 120 }),
    kelasNama: varchar("kelas_nama", { length: 200 }),
    kategori: varchar("kategori", { length: 30 }).default("lancar").notNull(),
    deskripsi: text("deskripsi").notNull(),
    status: varchar("status", { length: 30 }).default("selesai").notNull(),
    followupResolvedAt: timestamp("followup_resolved_at"),
    followupResolvedBy: text("followup_resolved_by").references(() => users.id),
    followupResolutionNote: text("followup_resolution_note"),
    attachmentUrl: text("attachment_url"),
    attachmentName: varchar("attachment_name", { length: 255 }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_wle_briefing_date").on(t.briefingId, t.eventDate),
    index("idx_wle_status").on(t.status),
  ],
);

export type WeekendBriefing = typeof weekendBriefings.$inferSelect;
export type WeekendBriefingComment = typeof weekendBriefingComments.$inferSelect;
export type WeekendBriefingAck = typeof weekendBriefingAcks.$inferSelect;
export type WeekendLogbookEntry = typeof weekendLogbookEntries.$inferSelect;

// â”€â”€â”€ TUKAR JADWAL ADMIN JAGA & PENGAWAS UJIAN (2-ARAH + CC MANDATORY) â”€â”€â”€â”€â”€â”€â”€

export const tukarJadwalRequests = pgTable(
  "tukar_jadwal_requests",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tipe: varchar("tipe", { length: 30 }).notNull(), // 'admin_jaga' | 'pengawas_ujian'
    jadwalAsalId: text("jadwal_asal_id").notNull(),
    jadwalAsalLabel: varchar("jadwal_asal_label", { length: 255 }).notNull(),
    jadwalTujuanId: text("jadwal_tujuan_id"),
    jadwalTujuanLabel: varchar("jadwal_tujuan_label", { length: 255 }),
    pemohonUserId: text("pemohon_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetUserId: text("target_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    alasan: text("alasan"),
    ccUserIds: jsonb("cc_user_ids").$type<string[]>().default([]).notNull(),
    status: varchar("status", { length: 30 })
      .default("menunggu_konfirmasi")
      .notNull(), // 'menunggu_konfirmasi' | 'disetujui' | 'ditolak' | 'dibatalkan'
    responCatatan: text("respon_catatan"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_tjr_pemohon").on(t.pemohonUserId),
    index("idx_tjr_target").on(t.targetUserId),
    index("idx_tjr_status").on(t.status),
  ],
);

export type TukarJadwalRequest = typeof tukarJadwalRequests.$inferSelect;

// â”€â”€â”€ CHAT INTERNAL 1-ON-1 ANTAR ANGGOTA â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export const internalChatMessages = pgTable(
  "internal_chat_messages",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    senderId: text("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    receiverId: text("receiver_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    attachmentUrl: text("attachment_url"),
    attachmentName: varchar("attachment_name", { length: 255 }),
    attachmentType: varchar("attachment_type", { length: 100 }),
    replyToId: text("reply_to_id"),
    replyToPreview: varchar("reply_to_preview", { length: 200 }),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    reactions: jsonb("reactions").$type<Record<string, string[]>>().default({}).notNull(),
    isRead: boolean("is_read").default(false).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_chat_pair_created").on(t.senderId, t.receiverId, t.createdAt),
    index("idx_chat_receiver_unread").on(t.receiverId, t.isRead),
  ],
);

export type InternalChatMessage = typeof internalChatMessages.$inferSelect;

// ─── REPOSITORY DOKUMEN ──────────────────────────────────────────────────────

export const dokumenFolders = pgTable(
  "dokumen_folders",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    parentId: text("parent_id").references((): AnyPgColumn => dokumenFolders.id, {
      onDelete: "cascade",
    }),
    name: varchar("name", { length: 255 }).notNull(),
    isPublicRead: boolean("is_public_read").default(false).notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_dokumen_folders_parent_name").on(t.parentId, t.name),
    index("idx_dokumen_folders_created_by").on(t.createdBy),
  ],
);

export type DokumenFolder = typeof dokumenFolders.$inferSelect;

export const dokumenFiles = pgTable(
  "dokumen_files",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    folderId: text("folder_id").references(() => dokumenFolders.id, {
      onDelete: "cascade",
    }),
    name: varchar("name", { length: 255 }).notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: varchar("mime_type", { length: 150 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedBy: text("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_dokumen_files_folder_name").on(t.folderId, t.name),
    index("idx_dokumen_files_uploaded_by").on(t.uploadedBy),
  ],
);

export type DokumenFile = typeof dokumenFiles.$inferSelect;

export const dokumenFolderAccess = pgTable(
  "dokumen_folder_access",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    folderId: text("folder_id")
      .notNull()
      .references(() => dokumenFolders.id, { onDelete: "cascade" }),
    targetType: varchar("target_type", { length: 20 }).notNull(), // 'divisi' | 'user'
    targetId: text("target_id").notNull(),
    permission: varchar("permission", { length: 30 }).notNull(), // 'full_access' | 'upload_organize' | 'upload_only' | 'read_only'
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_dokumen_access_folder_target").on(t.folderId, t.targetType, t.targetId),
    index("idx_dokumen_access_target").on(t.targetType, t.targetId),
  ],
);

export type DokumenFolderAccess = typeof dokumenFolderAccess.$inferSelect;

export const dokumenFavorites = pgTable(
  "dokumen_favorites",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemType: varchar("item_type", { length: 20 }).notNull(), // 'folder' | 'file'
    itemId: text("item_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_dokumen_favorites_user_item").on(t.userId, t.itemType, t.itemId),
  ],
);

export type DokumenFavorite = typeof dokumenFavorites.$inferSelect;

// ─── GOOGLE SHEETS & INTEGRASI ───────────────────────────────────────────────

export const googleIntegrations = pgTable("google_integrations", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  provider: varchar("provider", { length: 40 }).default("google_sheets").notNull(),
  isEnabled: boolean("is_enabled").default(false).notNull(),
  clientId: text("client_id").default("").notNull(),
  clientSecretEncrypted: text("client_secret_encrypted").default("").notNull(),
  accessTokenEncrypted: text("access_token_encrypted"),
  refreshTokenEncrypted: text("refresh_token_encrypted"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  authorizedBy: text("authorized_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type GoogleIntegration = typeof googleIntegrations.$inferSelect;

export const googleSheets = pgTable(
  "google_sheets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    spreadsheetId: varchar("spreadsheet_id", { length: 150 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    sheetUrl: text("sheet_url").notNull(),
    isPublicRead: boolean("is_public_read").default(false).notNull(),
    isManaged: boolean("is_managed").default(false).notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_google_sheets_created_by").on(t.createdBy),
    index("idx_google_sheets_spreadsheet_id").on(t.spreadsheetId),
  ],
);

export type GoogleSheetRecord = typeof googleSheets.$inferSelect;

export const googleSheetAccess = pgTable(
  "google_sheet_access",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sheetRecordId: text("sheet_record_id")
      .notNull()
      .references(() => googleSheets.id, { onDelete: "cascade" }),
    targetType: varchar("target_type", { length: 20 }).notNull(), // 'divisi' | 'user'
    targetId: text("target_id").notNull(),
    permission: varchar("permission", { length: 20 }).notNull(), // 'manage' | 'view'
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_google_sheet_access_sheet_target").on(
      t.sheetRecordId,
      t.targetType,
      t.targetId,
    ),
  ],
);

export type GoogleSheetAccess = typeof googleSheetAccess.$inferSelect;



export const coursePauses = pgTable("course_pauses", {
  id: text("id").primaryKey(),
  kelasId: text("kelas_id").references(() => kelasPelatihan.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason").notNull(),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  cancelledBy: text("cancelled_by").references(() => users.id),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
}, t => [index("course_pauses_class_dates").on(t.kelasId,t.startDate,t.endDate),
  check("course_pauses_dates_check", sql`${t.endDate} >= ${t.startDate}`)]);

export const partialAbsenceReports = pgTable("partial_absence_reports", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  workDate: date("work_date").notNull(),
  kind: text("kind").$type<"temporary" | "early_departure">().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  returnedAt: timestamp("returned_at", { withTimezone: true }),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
  reviewedBy: text("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("partial_absence_user_date").on(t.userId,t.workDate),
  index("partial_absence_status_date").on(t.status,t.workDate),
  check("partial_absence_kind_check", sql`${t.kind} IN ('temporary','early_departure')`),
  check("partial_absence_status_check", sql`${t.status} IN ('pending','approved','rejected')`),
  check("partial_absence_times_check", sql`${t.returnedAt} IS NULL OR (${t.kind} = 'temporary' AND ${t.returnedAt} > ${t.startedAt})`)]);

// ─── PERFORMANCE 2.0 (rahasia) ───────────────────────────────────────────────
// Trigger penguncian ada di drizzle/migrations/0102_performance_management.sql.

export type PerformancePeran = "penilai" | "reviewer" | "mengetahui" | "pemantau";
export type PerformanceBagian = "tugas" | "perilaku";
export type PerformanceTemplateStatus = "draft" | "active" | "retired";
export type PerformanceStatus = "draft" | "submitted" | "reviewed" | "acknowledged";

export const performanceAccess = pgTable("performance_access", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "restrict" }),
  peran: varchar("peran", { length: 20 }).$type<PerformancePeran>().notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("performance_access_active_peran").on(t.peran).where(sql`${t.isActive} AND ${t.peran} <> 'pemantau'`),
  check("performance_access_peran_check", sql`${t.peran} IN ('penilai','reviewer','mengetahui','pemantau')`),
]);

export const performancePeriod = pgTable("performance_period", {
  id: serial("id").primaryKey(),
  tahun: integer("tahun").notNull(),
  triwulan: integer("triwulan").notNull(),
  tanggalMulai: date("tanggal_mulai").notNull(),
  tanggalSelesai: date("tanggal_selesai").notNull(),
  status: varchar("status", { length: 10 }).$type<"open" | "closed">().notNull().default("open"),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("performance_period_unique").on(t.tahun, t.triwulan),
  check("performance_period_triwulan_check", sql`${t.triwulan} BETWEEN 1 AND 4`),
  check("performance_period_status_check", sql`${t.status} IN ('open','closed')`),
  check("performance_period_range_check", sql`${t.tanggalSelesai} > ${t.tanggalMulai}`),
]);

export const performanceTemplate = pgTable("performance_template", {
  id: serial("id").primaryKey(),
  subjectUserId: text("subject_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  versi: integer("versi").notNull(),
  status: varchar("status", { length: 10 }).$type<PerformanceTemplateStatus>().notNull().default("draft"),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
}, t => [
  uniqueIndex("performance_template_version").on(t.subjectUserId, t.versi),
  uniqueIndex("performance_template_one_active").on(t.subjectUserId).where(sql`${t.status} = 'active'`),
  uniqueIndex("performance_template_one_draft").on(t.subjectUserId).where(sql`${t.status} = 'draft'`),
  check("performance_template_status_check", sql`${t.status} IN ('draft','active','retired')`),
]);

export const performanceTemplateItem = pgTable("performance_template_item", {
  id: serial("id").primaryKey(),
  templateId: integer("template_id").notNull().references(() => performanceTemplate.id, { onDelete: "cascade" }),
  bagian: varchar("bagian", { length: 10 }).$type<PerformanceBagian>().notNull(),
  urutan: integer("urutan").notNull(),
  uraian: text("uraian").notNull(),
  bobotBp: integer("bobot_bp").notNull(),
}, t => [
  uniqueIndex("performance_template_item_order").on(t.templateId, t.bagian, t.urutan),
  check("performance_template_item_bagian_check", sql`${t.bagian} IN ('tugas','perilaku')`),
  check("performance_template_item_bobot_check", sql`${t.bobotBp} BETWEEN 1 AND 10000`),
]);

export const performanceAssessment = pgTable("performance_assessment", {
  id: text("id").primaryKey(),
  periodId: integer("period_id").notNull().references(() => performancePeriod.id, { onDelete: "restrict" }),
  subjectUserId: text("subject_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  templateId: integer("template_id").notNull().references(() => performanceTemplate.id, { onDelete: "restrict" }),
  subjectNama: varchar("subject_nama", { length: 200 }).notNull(),
  subjectJabatan: varchar("subject_jabatan", { length: 150 }),
  subjectDivisi: varchar("subject_divisi", { length: 200 }),
  status: varchar("status", { length: 15 }).$type<PerformanceStatus>().notNull().default("draft"),
  revision: integer("revision").notNull().default(0),
  totalTugas: numeric("total_tugas", { precision: 5, scale: 2 }),
  totalPerilaku: numeric("total_perilaku", { precision: 5, scale: 2 }),
  catatan: text("catatan"),
  alasanKembali: text("alasan_kembali"),
  evaluatorId: text("evaluator_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  evaluatorNama: varchar("evaluator_nama", { length: 200 }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewerId: text("reviewer_id").references(() => users.id, { onDelete: "restrict" }),
  reviewerNama: varchar("reviewer_nama", { length: 200 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  acknowledgerId: text("acknowledger_id").references(() => users.id, { onDelete: "restrict" }),
  acknowledgerNama: varchar("acknowledger_nama", { length: 200 }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("performance_assessment_subject_period").on(t.periodId, t.subjectUserId),
  check("performance_assessment_status_check", sql`${t.status} IN ('draft','submitted','reviewed','acknowledged')`),
  check("performance_assessment_not_self_check", sql`${t.subjectUserId} <> ${t.evaluatorId} AND (${t.reviewerId} IS NULL OR ${t.subjectUserId} <> ${t.reviewerId}) AND (${t.acknowledgerId} IS NULL OR ${t.subjectUserId} <> ${t.acknowledgerId})`),
]);

export const performanceAssessmentItem = pgTable("performance_assessment_item", {
  id: serial("id").primaryKey(),
  assessmentId: text("assessment_id").notNull().references(() => performanceAssessment.id, { onDelete: "cascade" }),
  bagian: varchar("bagian", { length: 10 }).$type<PerformanceBagian>().notNull(),
  urutan: integer("urutan").notNull(),
  uraian: text("uraian").notNull(),
  bobotBp: integer("bobot_bp").notNull(),
  nilai: smallint("nilai"),
  catatan: text("catatan"),
}, t => [
  uniqueIndex("performance_assessment_item_order").on(t.assessmentId, t.bagian, t.urutan),
  check("performance_assessment_item_bagian_check", sql`${t.bagian} IN ('tugas','perilaku')`),
  check("performance_assessment_item_bobot_check", sql`${t.bobotBp} BETWEEN 1 AND 10000`),
  check("performance_assessment_item_nilai_check", sql`${t.nilai} IS NULL OR ${t.nilai} BETWEEN 0 AND 100`),
]);

export const performanceEvent = pgTable("performance_event", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  assessmentId: text("assessment_id").references(() => performanceAssessment.id, { onDelete: "restrict" }),
  templateId: integer("template_id"),
  actorId: text("actor_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  aksi: varchar("aksi", { length: 40 }).notNull(),
  fromStatus: varchar("from_status", { length: 15 }),
  toStatus: varchar("to_status", { length: 15 }),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("performance_event_assessment").on(t.assessmentId, t.id)]);
