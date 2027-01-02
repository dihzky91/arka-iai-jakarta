import { expect, it, vi } from "vitest";
import { pegawaiFormSchema } from "@/components/pegawai/PegawaiForm";
import { pegawaiUpdateSchema } from "@/lib/validators/pegawai.schema";

vi.mock("@/server/actions/pegawai", () => ({}));

const form = {
  namaLengkap: "Pegawai Sintetis", email: "sintetis@example.invalid", emailPribadi: "", noHp: "", role: "staff",
  divisiId: "0", jabatan: "Staf", levelJabatan: "", jenisPegawai: "Tetap", tanggalMasuk: "", isActive: "true",
};

it("menerima Email Pribadi dan Tanggal Masuk kosong", () => {
  expect(pegawaiFormSchema.safeParse(form).success).toBe(true);
});

it("tetap menolak isian yang salah format", () => {
  expect(pegawaiFormSchema.safeParse({ ...form, emailPribadi: "bukan-email" }).success).toBe(false);
  expect(pegawaiFormSchema.safeParse({ ...form, tanggalMasuk: "01-02-2024" }).success).toBe(false);
});

it("update menerima null untuk mengosongkan isian", () => {
  const input = { id: "u1", namaLengkap: "Pegawai Sintetis", email: "sintetis@example.invalid", emailPribadi: null, tanggalMasuk: null };
  expect(pegawaiUpdateSchema.parse(input)).toMatchObject({ emailPribadi: null, tanggalMasuk: null });
});
