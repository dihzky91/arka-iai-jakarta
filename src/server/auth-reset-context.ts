import { AsyncLocalStorage } from "node:async_hooks";

export type ResetPasswordContext = {
  skipEmail?: boolean;
  capturedUrl?: string;
  roleName?: string;
  divisiNama?: string | null;
  inviterName?: string;
};

export const resetPasswordContext = new AsyncLocalStorage<ResetPasswordContext>();

