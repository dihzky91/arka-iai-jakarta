-- Pastikan satu akun user hanya terhubung ke satu pengawas.
-- Jika sebelumnya ada duplikat (kolom user_id belum unik), pertahankan
-- pengawas paling awal dan lepaskan koneksi duplikatnya.
UPDATE "pengawas" p
SET "user_id" = NULL, "updated_at" = now()
WHERE p."user_id" IS NOT NULL
  AND p."id" <> (
    SELECT p2."id"
    FROM "pengawas" p2
    WHERE p2."user_id" = p."user_id"
    ORDER BY p2."created_at" ASC, p2."id" ASC
    LIMIT 1
  );

CREATE UNIQUE INDEX IF NOT EXISTS "uniq_pengawas_user" ON "pengawas" USING btree ("user_id");
