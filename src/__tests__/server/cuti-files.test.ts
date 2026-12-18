import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/files/[...path]/route";

const { getSession, getCurrentUserAccess, findAttachment } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getCurrentUserAccess: vi.fn(),
  findAttachment: vi.fn(),
}));

vi.mock("@/lib/env", () => ({
  env: {
    STORAGE_ENV_PREFIX: "test",
    STORAGE_PUBLIC_BASE_URL: "/api/files",
    HOSTED_STORAGE_BASE_URL: "https://storage.example.invalid",
    HOSTED_STORAGE_SECRET: "test-only-storage-secret",
    HOSTED_STORAGE_SIGN_TTL_SECONDS: 60,
  },
}));
vi.mock("@/server/actions/auth", () => ({ getSession, getCurrentUserAccess }));
vi.mock("@/server/actions/_project-shared", () => ({ getGlobalAccess: vi.fn(), getProjectRole: vi.fn() }));
// Route memeriksa laporan ketidakhadiran (absenceReports) lebih dulu; query itu tidak boleh
// menghabiskan mock lampiran cuti, jadi dipisah berdasarkan tabel.
vi.mock("@/server/db", async () => {
  const { absenceReports } = await import("@/server/db/schema");
  return {
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({ limit: (n: number) => (table === absenceReports ? Promise.resolve([]) : findAttachment(n)) }),
        }),
      }),
    },
  };
});

const key = ["hosted", "test", "cuti-lampiran", "owner", "izin.pdf"];

function getAttachment() {
  const request = new NextRequest(`http://localhost/api/files/${key.join("/")}`);
  return GET(request, { params: Promise.resolve({ path: key }) });
}

describe("Akses route lampiran cuti hosted", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getCurrentUserAccess.mockResolvedValue({ isSuperAdmin: false, capabilities: ["cuti:view"] });
  });

  it("menolak permintaan tanpa sesi sebelum memeriksa pengajuan", async () => {
    getSession.mockResolvedValue(null);
    expect((await getAttachment()).status).toBe(401);
    expect(findAttachment).not.toHaveBeenCalled();
  });

  it("mengizinkan pemilik melihat unggahannya sebelum pengajuan dibuat", async () => {
    getSession.mockResolvedValue({ user: { id: "owner" } });
    getCurrentUserAccess.mockResolvedValue({ isSuperAdmin: false, capabilities: ["cuti:create"] });
    const response = await getAttachment();
    expect(response.status).toBe(302);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(findAttachment).not.toHaveBeenCalled();
  });

  it("menolak pembaca saat lampiran tidak terkait pengajuan yang dapat diakses", async () => {
    getSession.mockResolvedValue({ user: { id: "other" } });
    findAttachment.mockResolvedValue([]);
    const response = await getAttachment();
    expect(response.status).toBe(403);
    expect(response.headers.get("Location")).toBeNull();
  });

  it("mengizinkan pembaca hanya setelah query cakupan menemukan pengajuan terkait", async () => {
    getSession.mockResolvedValue({ user: { id: "approver" } });
    findAttachment.mockResolvedValue([{ id: "linked-request" }]);
    expect((await getAttachment()).status).toBe(302);
    expect(findAttachment).toHaveBeenCalledWith(1);
  });
});
