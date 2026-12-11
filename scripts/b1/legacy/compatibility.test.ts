// @vitest-environment node
import { createRequire } from "node:module";
import { afterAll, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { absensiKaryawan, users } from "@/server/db/schema";
import { sendChatMessage } from "@/server/actions/internal-chat";
import { getNotificationsWithMeta } from "@/server/actions/notifications";
import { listAbsensiKaryawan } from "@/server/actions/absensi";

const state = vi.hoisted(() => ({
  executor: undefined as unknown,
  userId: "b1-legacy-sender",
}));
vi.mock("@/server/db", () => ({ get db() { return state.executor; } }));
vi.mock("@/server/actions/auth", () => ({
  requirePermission: async () => ({ user: { id: state.userId } }),
  requireSession: async () => ({ user: { id: state.userId } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const url = new URL(process.env.B1_REPLAY_DATABASE_URL ?? "invalid:");
if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
    url.pathname !== "/arka_b1_replay" || url.search || url.hash) {
  throw new Error("Legacy workflow requires a disposable loopback replay database.");
}
const { Pool } = createRequire(import.meta.url)("pg");
const pool = new Pool({ connectionString: url.toString() });
const local = drizzle(pool);
const sender = "b1-legacy-sender";
const receiver = "b1-legacy-recipient";
const rollback = Symbol("rollback legacy smoke");

afterAll(() => pool.end());

it("runs main's raw attendance, geofence read and Chat inbox against the expanded schema", async () => {
  const legacyClock = await import("@/server/actions/absensi-clock");
  const getConfig = Reflect.get(legacyClock,"getAbsensiConfig") as () => Promise<unknown>;
  expect(typeof getConfig).toBe("function");
  await expect(local.transaction(async (tx) => {
    state.executor = tx;
    try {
      await tx.insert(users).values([
        {id:sender,namaLengkap:"B1 Legacy Sender",email:"legacy-sender@example.invalid"},
        {id:receiver,namaLengkap:"B1 Legacy Recipient",email:"legacy-recipient@example.invalid"},
      ]);
      await tx.insert(absensiKaryawan).values({id:"b1-legacy-clock",userId:sender,tanggal:"2026-12-14"});
      expect(await listAbsensiKaryawan({userId:sender})).toMatchObject({total:1,rows:[{id:"b1-legacy-clock"}]});
      expect(await getConfig()).toMatchObject({locations:[]});
      expect(await sendChatMessage({receiverId:receiver,body:"B1 legacy smoke only"})).toMatchObject({ok:true});
      state.userId=receiver;
      expect(await getNotificationsWithMeta()).toMatchObject({total:1,unreadCount:1});
      throw rollback;
    } finally {
      state.executor=undefined;
    }
  })).rejects.toBe(rollback);
});
