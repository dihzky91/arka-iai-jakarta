-- Opsional: kunci approver tahap 2 pada konfigurasi cuti (mis. otomatis ke Direktur)

ALTER TABLE "konfigurasi_cuti"
  ADD COLUMN IF NOT EXISTS "default_approver_tahap_2_id" text
  REFERENCES "users"("id") ON DELETE SET NULL;
