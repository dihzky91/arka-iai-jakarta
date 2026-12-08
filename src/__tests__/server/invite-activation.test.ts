import { beforeEach, describe, expect, it, vi } from "vitest";
import { activateInvitationAfterPasswordReset } from "@/server/lib/activate-invitation";
import { userInvitations, users } from "@/server/db/schema";

const { loadUser, acceptInvitation, update, writeAuditLog } = vi.hoisted(() => ({
  loadUser: vi.fn(),
  acceptInvitation: vi.fn(),
  update: vi.fn(),
  writeAuditLog: vi.fn(),
}));

vi.mock("@/server/db", () => ({
  db: {
    transaction: (run: (tx: unknown) => unknown) => run({
      select: () => ({ from: () => ({ where: () => ({ for: loadUser }) }) }),
      update,
    }),
  },
}));
vi.mock("@/server/lib/audit", () => ({ writeAuditLog }));

describe("Aktivasi akun setelah reset password terverifikasi", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    update.mockReturnValue({ set: () => ({ where: () => ({ returning: acceptInvitation }) }) });
  });

  it("tidak mengaktifkan kembali akun lama yang pernah diaktivasi", async () => {
    loadUser.mockResolvedValue([{ email: "staff@example.invalid", activatedAt: new Date(0) }]);
    await activateInvitationAfterPasswordReset("user-id");
    expect(update).not.toHaveBeenCalled();
  });

  it("tidak mengaktifkan akun tanpa undangan yang memenuhi syarat", async () => {
    loadUser.mockResolvedValue([{ email: "staff@example.invalid", activatedAt: null }]);
    acceptInvitation.mockResolvedValue([]);
    await activateInvitationAfterPasswordReset("user-id");
    expect(update).toHaveBeenCalledExactlyOnceWith(userInvitations);
    expect(writeAuditLog).not.toHaveBeenCalled();
  });

  it("mengaktifkan akun setelah undangan yang memenuhi syarat diterima", async () => {
    loadUser.mockResolvedValue([{ email: "staff@example.invalid", activatedAt: null }]);
    acceptInvitation.mockResolvedValue([{ id: "invite-id" }]);
    await activateInvitationAfterPasswordReset("user-id");
    expect(update).toHaveBeenNthCalledWith(1, userInvitations);
    expect(update).toHaveBeenNthCalledWith(2, users);
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ aksi: "ACCOUNT_ACTIVATED", userId: "user-id" }));
  });
});
